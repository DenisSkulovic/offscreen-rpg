import { AsyncLocalStorage } from 'node:async_hooks';
import type { Database, Transaction, TransactionPolicy } from '@offscreen/db';
import type { AccountId, UUID } from '@offscreen/library/contracts';
import type { ExecutorContext, NamespaceConfig } from '@offscreen/library/server';
import { createLibraryService } from '@offscreen/library/server';
import { createFixtureAuthority } from './authority.js';
import type { FiniteBarrierController } from './fault-controller.js';

export type OriginEvent = Readonly<{
  scopeId: UUID;
  sequence: number;
  event: 'send-start' | 'send-settled' | 'body-terminal';
  method: 'GET' | 'PUT' | 'HEAD' | 'other';
}>;

type FixtureInvocationState = {
  scenarioId: string;
  ordinal: number;
};

const invocationState = new AsyncLocalStorage<FixtureInvocationState>();
const transactionActive = new AsyncLocalStorage<boolean>();

export function isFixtureDatabaseTransactionActive(): boolean {
  return transactionActive.getStore() === true;
}

/** Tagged scenario id of the active fixture invocation, when one is active. */
export function currentFixtureScenarioId(): string | undefined {
  return invocationState.getStore()?.scenarioId;
}

export function runFixtureInvocation<T>(scenarioId: string, run: () => Promise<T>): Promise<T> {
  return invocationState.run({ scenarioId, ordinal: 0 }, run);
}

export type FixtureObservations = {
  /** Origin events observed while a database transaction was active (a violation). */
  originUnderTransaction: OriginEvent[];
  /** All origin events seen, in order. */
  origin: OriginEvent[];
  /** Retained observer exceptions; never swallowed as success. */
  observerErrors: unknown[];
};

export function createFixtureObservations(): FixtureObservations {
  return { originUnderTransaction: [], origin: [], observerErrors: [] };
}

export function createPassthroughOriginObserver(
  delegate?: (event: OriginEvent) => void,
  observations: FixtureObservations = createFixtureObservations(),
): (event: OriginEvent) => void {
  return (event) => {
    observations.origin.push(event);
    if (isFixtureDatabaseTransactionActive()) {
      observations.originUnderTransaction.push(event);
    }
    try {
      delegate?.(event);
    } catch (error) {
      // The factory contract keeps routing unaffected, but the failure is retained for assertion.
      observations.observerErrors.push(error);
    }
  };
}

export function wrapDatabase(
  db: Database,
  controller: FiniteBarrierController | null,
): Database {
  return {
    db: db.db,
    withClient: db.withClient.bind(db),
    checkConnection: db.checkConnection.bind(db),
    telemetrySnapshot: db.telemetrySnapshot.bind(db),
    close: db.close.bind(db),
    transaction<T>(policy: TransactionPolicy, run: (tx: Transaction) => Promise<T>): Promise<T> {
      const state = invocationState.getStore();
      const ordinal = state?.ordinal ?? 0;
      if (state) {
        state.ordinal += 1;
      }

      const gate = async (edge: 'before' | 'after-commit'): Promise<void> => {
        if (controller === null || state === undefined) {
          return;
        }
        await controller.awaitGate({
          scenarioId: state.scenarioId,
          policyName: policy.name,
          ordinal,
          edge,
        });
      };

      return (async () => {
        await gate('before');
        const result = await db.transaction(policy, async (tx) =>
          transactionActive.run(true, () => run(tx)),
        );
        await gate('after-commit');
        return result;
      })();
    },
  };
}

export type ComposeFixtureInput = Readonly<{
  /** Trusted synthetic actor identity; never derived from operation arguments. */
  actor: AccountId;
  database: Database;
  namespaces: readonly NamespaceConfig[];
  executor: ExecutorContext;
  observeOrigin?: (event: OriginEvent) => void;
  barrierController?: FiniteBarrierController | null;
  /** Test-only: wraps ONLY the service's lockOpening (receives the REAL one). composed.authority stays real. */
  lockOpening?: (real: ReturnType<typeof createFixtureAuthority>['lockOpening']) => ReturnType<typeof createFixtureAuthority>['lockOpening'];
  /** Test-only (R12-07): wraps the SERVICE's whole authority port (receives the real one). composed.authority stays real. */
  serviceAuthority?: (real: ReturnType<typeof createFixtureAuthority>) => ReturnType<typeof createFixtureAuthority>;
}>;

export type ComposeFixtureResult = Readonly<{
  service: ReturnType<typeof createLibraryService>;
  authority: ReturnType<typeof createFixtureAuthority>;
  database: Database;
  /** Retained test observations; assert originUnderTransaction and observerErrors are empty. */
  observations: FixtureObservations;
  /** The exact observer handed to the service factory (records into observations). */
  observeOrigin: (event: OriginEvent) => void;
}>;

export function composeFixture(input: ComposeFixtureInput): ComposeFixtureResult {
  const authority = createFixtureAuthority(input.actor);
  // Always install the transaction observation wrapper, with or without a configured barrier.
  const database = wrapDatabase(input.database, input.barrierController ?? null);
  const observations = createFixtureObservations();
  const observeOrigin = createPassthroughOriginObserver(input.observeOrigin, observations);
  const lockWrapped = input.lockOpening === undefined ? authority : { ...authority, lockOpening: input.lockOpening(authority.lockOpening.bind(authority)) };
  const serviceAuthority = input.serviceAuthority === undefined ? lockWrapped : input.serviceAuthority(lockWrapped);
  const service = createLibraryService({
    database,
    authority: serviceAuthority,
    namespaces: input.namespaces,
    executor: input.executor,
    observeOrigin,
  });
  return { service, authority, database, observations, observeOrigin };
}
