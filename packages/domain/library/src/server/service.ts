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
  type OriginEvent,
} from '../internal/namespace.js';
import { LibraryError } from './capture.js';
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
  executor: ExecutorContext;
}>;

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
  validateExecutorContext(input.executor);
  validateNamespaces(input.namespaces);

  const deadlineEpochMs = input.executor.deadlineEpochMs;
  let remainingMs = () => {
    const left = deadlineEpochMs - Date.now();
    if (!Number.isInteger(left) || left <= 0) {
      throw new LibraryError('not-eligible');
    }
    return left;
  };

  const deps: ServiceDependencies = {
    database: input.database,
    authority: input.authority,
    namespaces: input.namespaces,
    executor: input.executor,
  };

  const ownedResolver = createNamespaceResolver(input.namespaces, input.observeOrigin);
  const workbench = makeWorkbench(deps);
  const reference = makeReference(deps);
  const publicationPort = makePublication(deps);

  let closed = false;
  let inFlight = 0;
  let closeDrain: (() => void) | null = null;

  const admit = async <R>(operation: () => Promise<R>): Promise<R> => {
    if (closed) {
      throw new LibraryError('unavailable');
    }
    inFlight += 1;
    try {
      return await operation();
    } finally {
      inFlight -= 1;
      if (closed && inFlight === 0 && closeDrain !== null) {
        closeDrain();
        closeDrain = null;
      }
    }
  };

  return {
    mission(bind: Readonly<{ scope: MissionScope; view: KnowledgeView }>) {
      const bound = { kind: 'mission' as const, scope: bind.scope, view: bind.view };
      const reader = makeMissionReader(deps, bound);

      return {
        listShelves: () => admit(() => reader.listShelves(remainingMs())),
        browse: (browseInput: BrowseInput) =>
          admit(() => reader.browse(remainingMs(), browseInput)),
        find: (findInput: FindInput) => admit(() => reader.find(remainingMs(), findInput)),
        read: (readInput: ReadInput) => admit(() => reader.read(remainingMs(), readInput)),
        compare: (compareInput: CompareInput) =>
          admit(() => reader.compare(remainingMs(), compareInput)),
        inspectStage: () => admit(() => reader.inspectStage(remainingMs())),
        readArtifact: (artifactInput: { artifact: ArtifactRef } & Range) =>
          admit(() => reader.readArtifact(remainingMs(), artifactInput)),
        mutate: (request: MutationRequest) =>
          admit(async () => {
            const missionBound = { scope: bind.scope, view: bind.view };
            if (request.mutation.kind === 'discard') {
              return workbench.mutation.discardArtifact(
                missionBound,
                request,
                remainingMs(),
              );
            }
            const reserved: MutationReserveResult = await workbench.mutation.reserveMutation(
              missionBound,
              request,
              remainingMs(),
            );
            if (!('disposition' in reserved)) {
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

    history(bind: Readonly<{ campaign: OwnedCampaignRef; sceneId: UUID; view: KnowledgeView }>) {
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
      ...publicationPort,
      readAdoption: (input: Readonly<{
        scope: MissionScope;
        result: ResultRef;
        prepared: PreparedRef;
      }>) =>
        admit(() =>
          readAdoption(
            deps,
            { scope: input.scope, result: input.result },
            input.prepared,
            remainingMs(),
          ),
        ),
    },

    reference: {
      prepareReference: (intentId: UUID) =>
        admit(() => reference.prepareReference(intentId)),
      admitReference: (
        tx: Transaction,
        intentId: UUID,
        prepared: Parameters<typeof reference.admitReference>[2],
      ) => reference.admitReference(tx, intentId, prepared),
      withdrawRelease: (releaseId: UUID, expectedEpoch: number) =>
        admit(() => reference.withdrawRelease(releaseId, expectedEpoch)),
      revokeAttachment: (
        tx: Transaction,
        campaign: OwnedCampaignRef,
        setId: UUID,
        attachmentId: UUID,
        expectedEpoch: number,
      ) => reference.revokeAttachment(tx, campaign, setId, attachmentId, expectedEpoch),
    },

    recovery: {
      recoverMutation: (scope: MissionScope, key: RecoveryKey) =>
        admit(() => recoverMutation(deps, scope, key, remainingMs())),
      recoverOpening: (key: RecoveryKey) =>
        admit(() => recoverOpeningPreparation(deps, key, remainingMs())),
      recoverReference: (key: RecoveryKey) =>
        admit(() => reference.recoverReference(key)),
      recoverPassage: (scope: MissionScope, key: RecoveryKey) =>
        admit(() => recoverPassage(deps, scope, key, remainingMs())),
      abandonMutation: (scope: MissionScope, key: RecoveryKey) =>
        admit(() => abandonMutation(deps, scope, key, remainingMs())),
    },

    async close(): Promise<void> {
      if (closed) {
        return;
      }
      closed = true;
      if (inFlight > 0) {
        await new Promise<void>((resolve) => {
          closeDrain = resolve;
        });
      }
      ownedResolver.close();
    },
  };
}