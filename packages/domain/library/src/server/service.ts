import type { Database, Transaction } from '@offscreen/db';
import type {
  ArtifactRef,
  BrowseInput,
  CompareInput,
  FindInput,
  KnowledgeView,
  MissionScope,
  MutationReceipt,
  MutationRequest,
  Passage,
  PreparedRef,
  Range,
  ReadInput,
  ResultRef,
  UUID,
} from '../contracts/index.js';
import type {
  AuthorityPort,
  ExecutorContext,
  NamespaceConfig,
  OwnedCampaignRef,
} from './access.js';
import type { RecoveryKey } from '../internal/effects.js';
import {
  createNamespaceResolver,
  detachNamespaceConfigs,
  type NamespaceResolver,
  type OriginEvent,
} from '../internal/namespace.js';
import { captureLibraryValue, LibraryError } from './capture.js';
import {
  makeHistoryReader,
  makeMissionReader,
  type BoundHistoryReadScope,
} from './navigation.js';
import {
  makePublication,
  readAdoption,
  recoverOpeningPreparation,
  recoverPassage,
} from './publication.js';
import { makeReference } from './reference-releases.js';
import {
  abandonMutation,
  makeWorkbench,
  recoverMutation,
  type MutationDispatchResult,
  type MutationReserveResult,
} from './workbench.js';

const MAX_NAMESPACE_CONFIGS = 8;
const PUBLIC_INPUT_BYTE_CAP = 128 * 1024;
const EXECUTOR_BUDGET_MS = 45 * 60 * 1000;

type CreateLibraryServiceInput = Readonly<{
  database: Database;
  authority: AuthorityPort;
  namespaces: readonly NamespaceConfig[];
  executor: ExecutorContext;
  observeOrigin?: (event: OriginEvent) => void;
}>;

type ServiceDependencies = Readonly<{
  database: Database;
  authority: AuthorityPort;
  namespaces: readonly NamespaceConfig[];
  resolver: NamespaceResolver;
  executor: ExecutorContext;
}>;

const REQUIRED_AUTHORITY_METHODS = [
  'lockOpening',
  'lockReference',
  'lockEligible',
  'checkRead',
  'lockCustody',
  'checkConsultations',
  'lockReleaseControl',
  'lockAttachmentControl',
  'checkBody',
  'checkResult',
  'checkHistoricalAdoption',
] as const satisfies readonly (keyof AuthorityPort)[];

function validateAuthority(authority: AuthorityPort): void {
  if (authority === null || typeof authority !== 'object') {
    throw new LibraryError('invalid-input');
  }
  for (const name of REQUIRED_AUTHORITY_METHODS) {
    if (typeof authority[name] !== 'function') {
      throw new LibraryError('invalid-input');
    }
  }
}

export function detachExecutor(executor: ExecutorContext): ExecutorContext {
  validateExecutorContext(executor);
  const stopped = executor.stoppedExecutors ?? [];
  if (!Array.isArray(stopped)) {
    throw new LibraryError('invalid-input');
  }
  return Object.freeze({
    executorId: executor.executorId,
    deadlineEpochMs: executor.deadlineEpochMs,
    stoppedExecutors: Object.freeze(
      stopped.map((entry) => {
        if (
          typeof entry?.executorId !== 'string' ||
          typeof entry.exitReceiptId !== 'string'
        ) {
          throw new LibraryError('invalid-input');
        }
        return Object.freeze({
          executorId: entry.executorId,
          exitReceiptId: entry.exitReceiptId,
        });
      }),
    ),
  });
}

function validateExecutorContext(executor: ExecutorContext): void {
  if (typeof executor.executorId !== 'string' || executor.executorId.length === 0) {
    throw new LibraryError('invalid-input');
  }
  const deadline = executor.deadlineEpochMs;
  if (!Number.isFinite(deadline) || !Number.isInteger(deadline)) {
    throw new LibraryError('invalid-input');
  }
  const remainingMs = deadline - Date.now();
  if (remainingMs <= 0 || remainingMs > EXECUTOR_BUDGET_MS) {
    throw new LibraryError('not-eligible');
  }
}

function validateNamespaces(namespaces: readonly NamespaceConfig[]): void {
  if (namespaces.length > MAX_NAMESPACE_CONFIGS) {
    throw new LibraryError('limit-exceeded');
  }
}

export function createLibraryService(input: CreateLibraryServiceInput) {
  validateAuthority(input.authority);
  const executor = detachExecutor(input.executor);
  validateNamespaces(input.namespaces);

  const deadlineEpochMs = executor.deadlineEpochMs;
  let remainingMs = () => {
    const left = deadlineEpochMs - Date.now();
    if (!Number.isInteger(left) || left <= 0) {
      throw new LibraryError('not-eligible');
    }
    return left;
  };

  // One immutable configuration snapshot and one resolver (one D01 client and
  // handler per configured scope) for the whole factory lifetime.
  const namespaces = detachNamespaceConfigs(input.namespaces);
  const ownedResolver = createNamespaceResolver(namespaces, input.observeOrigin);

  const deps: ServiceDependencies = {
    database: input.database,
    authority: input.authority,
    namespaces,
    resolver: ownedResolver,
    executor,
  };

  const workbench = makeWorkbench(deps);
  const reference = makeReference(deps);
  const publicationPort = makePublication(deps);

  let closed = false;
  let inFlight = 0;
  let drained: (() => void) | null = null;
  let closePromise: Promise<void> | null = null;

  const admit = <R>(operation: () => Promise<R>): Promise<R> => {
    if (closed) {
      return Promise.reject(new LibraryError('unavailable'));
    }
    inFlight += 1;
    const settle = () => {
      inFlight -= 1;
      if (closed && inFlight === 0 && drained !== null) {
        const done = drained;
        drained = null;
        setImmediate(done);
      }
    };
    let running: Promise<R>;
    try {
      running = operation();
    } catch (error) {
      settle();
      return Promise.reject(error);
    }
    return running.finally(settle);
  };

  // Synchronous, exact, detached capture of caller-owned input BEFORE any
  // property of the caller's object is inspected and before async work.
  const deepFreeze = <T>(value: T): T => {
    if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const key of Reflect.ownKeys(value)) {
        deepFreeze((value as Record<PropertyKey, unknown>)[key]);
      }
    }
    return value;
  };
  const capture = <T>(value: T): T =>
    deepFreeze(captureLibraryValue(value, PUBLIC_INPUT_BYTE_CAP) as T);
  const refuse = (error: unknown): Promise<never> => Promise.reject(error);

  // Wrap a public async use case: capture all args (after an optional
  // caller-owned leading transaction), then admit and track settlement.
  const op =
    <A extends readonly unknown[], R>(fn: (...args: A) => Promise<R>) =>
    (...args: A): Promise<R> => {
      let captured: A;
      try {
        captured = capture(args) as A;
      } catch (error) {
        return refuse(error);
      }
      return admit(() => fn(...captured));
    };
  const opTx =
    <T, A extends readonly unknown[], R>(fn: (tx: T, ...args: A) => Promise<R>) =>
    (tx: T, ...args: A): Promise<R> => {
      let captured: A;
      try {
        captured = capture(args) as A;
      } catch (error) {
        return refuse(error);
      }
      return admit(() => fn(tx, ...captured));
    };

  return {
    mission(rawBind: Readonly<{ scope: MissionScope; view: KnowledgeView }>) {
      const bind = capture(rawBind);
      const bound = { kind: 'mission' as const, scope: bind.scope, view: bind.view };
      const reader = makeMissionReader(deps, bound);

      return {
        listShelves: () => admit(() => reader.listShelves(remainingMs())),
        browse: op((browseInput: BrowseInput) => reader.browse(remainingMs(), browseInput)),
        find: op((findInput: FindInput) => reader.find(remainingMs(), findInput)),
        read: op((readInput: ReadInput) => reader.read(remainingMs(), readInput)),
        compare: op((compareInput: CompareInput) =>
          reader.compare(remainingMs(), compareInput),
        ),
        inspectStage: () => admit(() => reader.inspectStage(remainingMs())),
        readArtifact: op((artifactInput: { artifact: ArtifactRef } & Range) =>
          reader.readArtifact(remainingMs(), artifactInput),
        ),
        mutate: op(async (request: MutationRequest) => {
          const missionBound = { scope: bind.scope, view: bind.view };
          if (request.mutation.kind === 'discard') {
            return workbench.mutation.discardArtifact(missionBound, request, remainingMs());
          }
          const reserved: MutationReserveResult = await workbench.mutation.reserveMutation(
            missionBound,
            request,
            remainingMs(),
          );
          if (reserved.disposition !== 'pending') {
            return reserved;
          }
          const dispatch: MutationDispatchResult = await workbench.mutation.dispatchMutation(
            missionBound,
            request,
            remainingMs(),
          );
          return workbench.mutation.settleMutation(
            missionBound,
            request,
            dispatch,
            remainingMs(),
          );
        }),
      };
    },

    history(
      rawBind: Readonly<{ campaign: OwnedCampaignRef; sceneId: UUID; view: KnowledgeView }>,
    ) {
      const bind = capture(rawBind);
      const bound: BoundHistoryReadScope = {
        kind: 'history',
        campaign: bind.campaign,
        sceneId: bind.sceneId,
        view: bind.view,
      };
      const reader = makeHistoryReader(deps, bound);
      return {
        readPassage: (): Promise<Readonly<{ view: KnowledgeView; passage: Passage }>> =>
          admit(() => reader.readPassage(remainingMs())),
      };
    },

    publication: {
      reserveCapacity: opTx(
        (tx: Transaction, scope: MissionScope, view: KnowledgeView) =>
          publicationPort.reserveCapacity(tx, scope, view),
      ),
      prepareOpening: op((intentId: UUID) => publicationPort.prepareOpening(intentId)),
      verifyOpening: opTx(
        (
          tx: Transaction,
          intentId: UUID,
          prepared: Parameters<typeof publicationPort.verifyOpening>[2],
        ) => publicationPort.verifyOpening(tx, intentId, prepared),
      ),
      prepareAdoption: op((input: Parameters<typeof publicationPort.prepareAdoption>[0]) =>
        publicationPort.prepareAdoption(input),
      ),
      adoptPrepared: opTx(
        (
          tx: Transaction,
          input: Parameters<typeof publicationPort.adoptPrepared>[1],
          prepared: PreparedRef,
        ) => publicationPort.adoptPrepared(tx, input, prepared),
      ),
      seal: op((input: Parameters<typeof publicationPort.seal>[0]) =>
        publicationPort.seal(input),
      ),
      readAdoption: op(
        (input: Readonly<{ scope: MissionScope; result: ResultRef; prepared: PreparedRef }>) =>
          readAdoption(
            deps,
            { scope: input.scope, result: input.result },
            input.prepared,
            remainingMs(),
          ),
      ),
    },

    reference: {
      prepareReference: op((intentId: UUID) => reference.prepareReference(intentId)),
      admitReference: opTx(
        (
          tx: Transaction,
          intentId: UUID,
          prepared: Parameters<typeof reference.admitReference>[2],
        ) => reference.admitReference(tx, intentId, prepared),
      ),
      withdrawRelease: op((releaseId: UUID, expectedEpoch: number) =>
        reference.withdrawRelease(releaseId, expectedEpoch),
      ),
      revokeAttachment: opTx(
        (
          tx: Transaction,
          campaign: OwnedCampaignRef,
          setId: UUID,
          attachmentId: UUID,
          expectedEpoch: number,
        ) => reference.revokeAttachment(tx, campaign, setId, attachmentId, expectedEpoch),
      ),
    },

    recovery: {
      recoverMutation: op((scope: MissionScope, key: RecoveryKey) =>
        recoverMutation(deps, scope, key, remainingMs()),
      ),
      recoverOpening: op((key: RecoveryKey) =>
        recoverOpeningPreparation(deps, key, remainingMs()),
      ),
      recoverReference: op((key: RecoveryKey) => reference.recoverReference(key)),
      recoverPassage: op((scope: MissionScope, key: RecoveryKey) =>
        recoverPassage(deps, scope, key, remainingMs()),
      ),
      abandonMutation: op((scope: MissionScope, key: RecoveryKey) =>
        abandonMutation(deps, scope, key, remainingMs()),
      ),
    },

    close(): Promise<void> {
      if (closePromise !== null) {
        return closePromise;
      }
      closed = true;
      closePromise = (async () => {
        if (inFlight > 0) {
          await new Promise<void>((resolve) => {
            drained = resolve;
          });
        }
        // Owned transport only; the caller-owned database is never closed.
        ownedResolver.close();
      })();
      return closePromise;
    },
  };
}
