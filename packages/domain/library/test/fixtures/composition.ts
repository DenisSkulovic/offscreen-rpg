import { AsyncLocalStorage } from 'node:async_hooks';
import type { Database, Transaction, TransactionPolicy } from '@offscreen/db';
import type { UUID } from '@offscreen/library/contracts';
import type { ExecutorContext, NamespaceConfig } from '@offscreen/library/server';
import { createLibraryService } from '@offscreen/library/server';
import { createFixtureAuthority } from './authority.js';
import type { FiniteBarrierController } from './fault-controller.js';

type OriginEvent = Readonly<{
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

export function runFixtureInvocation<T>(scenarioId: string, run: () => Promise<T>): Promise<T> {
  return invocationState.run({ scenarioId, ordinal: 0 }, run);
}

export function createPassthroughOriginObserver(
  delegate?: (event: OriginEvent) => void,
): (event: OriginEvent) => void {
  return (event) => {
    try {
      delegate?.(event);
    } catch {
      // Contract: observer failures are non-routing and swallowed by the factory.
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
      const scenarioId = state?.scenarioId ?? controller?.spec.scenarioId ?? '';

      const gate = async (edge: 'before' | 'after-commit'): Promise<void> => {
        if (controller === null) {
          return;
        }
        await controller.awaitGate({
          scenarioId,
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
  database: Database;
  namespaces: readonly NamespaceConfig[];
  executor: ExecutorContext;
  observeOrigin?: (event: OriginEvent) => void;
  barrierController?: FiniteBarrierController | null;
}>;

export type ComposeFixtureResult = Readonly<{
  service: ReturnType<typeof createLibraryService>;
  authority: ReturnType<typeof createFixtureAuthority>;
  database: Database;
}>;

export function composeFixture(input: ComposeFixtureInput): ComposeFixtureResult {
  const authority = createFixtureAuthority();
  const database =
    input.barrierController === undefined
      ? input.database
      : wrapDatabase(input.database, input.barrierController ?? null);
  const observeOrigin = input.observeOrigin ?? createPassthroughOriginObserver();
  const service = createLibraryService({
    database,
    authority,
    namespaces: input.namespaces,
    executor: input.executor,
    observeOrigin,
  });
  return { service, authority, database };
}