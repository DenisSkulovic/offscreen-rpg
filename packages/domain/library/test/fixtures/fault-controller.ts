import { DatabaseTransactionError } from '@offscreen/db';

export const FIXTURE_BARRIER_DEADLINE_MS = 15_000;

export type FixtureBarrierEdge = 'before' | 'after-commit';
export type FixtureBarrierAction = 'pause' | 'suppress-ack';

export type FiniteBarrierSpec = Readonly<{
  scenarioId: string;
  policyName: string;
  ordinal: number;
  edge: FixtureBarrierEdge;
  action: FixtureBarrierAction;
}>;

export type FixtureBarrierInvocation = Readonly<{
  scenarioId: string;
  policyName: string;
  ordinal: number;
  edge: FixtureBarrierEdge;
}>;

export class FixtureBarrierError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FixtureBarrierError';
  }
}

export type FiniteBarrierController = Readonly<{
  spec: FiniteBarrierSpec;
  arrived: Promise<void>;
  release: () => void;
  assertTriggered: () => void;
  awaitGate: (invocation: FixtureBarrierInvocation) => Promise<void>;
}>;

export function createFiniteBarrierController(spec: FiniteBarrierSpec): FiniteBarrierController {
  if (spec.action === 'suppress-ack' && spec.edge !== 'after-commit') {
    throw new FixtureBarrierError('unsupported fixture barrier action for edge');
  }
  let consumed = false;
  let released = false;
  let seenBefore = false;
  let seenAfterCommit = false;
  let arrivalFailure: FixtureBarrierError | undefined;
  let arrivalTimer: ReturnType<typeof setTimeout> | undefined;

  let resolveRelease!: () => void;
  const releaseWait = new Promise<void>((resolve) => {
    resolveRelease = resolve;
  });

  let resolveArrived!: () => void;
  let rejectArrived!: (error: FixtureBarrierError) => void;
  const arrived = new Promise<void>((resolve, reject) => {
    resolveArrived = resolve;
    rejectArrived = reject;
  });
  // A scenario may fail before anyone awaits its arrival. Keep the rejection
  // observable to every later await without an unhandled-rejection side effect.
  void arrived.catch(() => {});

  const clearArrivalTimer = (): void => {
    if (arrivalTimer !== undefined) clearTimeout(arrivalTimer);
    arrivalTimer = undefined;
  };
  const failArrival = (message: string): FixtureBarrierError => {
    const error = new FixtureBarrierError(message);
    if (!consumed && arrivalFailure === undefined) {
      arrivalFailure = error;
      clearArrivalTimer();
      rejectArrived(error);
    }
    return error;
  };
  const assertTriggered = (): void => {
    if (!consumed) throw failArrival('expected fixture barrier was not reached');
  };

  const release = (): void => {
    if (!consumed) throw new FixtureBarrierError('fixture barrier released before arrival');
    if (released) return;
    released = true;
    resolveRelease();
  };

  const awaitGate = async (invocation: FixtureBarrierInvocation): Promise<void> => {
    const matches =
      invocation.scenarioId === spec.scenarioId &&
      invocation.policyName === spec.policyName &&
      invocation.ordinal === spec.ordinal;
    if (!matches) {
      return;
    }
    if (arrivalFailure !== undefined) throw arrivalFailure;
    // The wrapper emits BOTH edges for each successful managed transaction.
    // Only the selected edge fires the fault; the other is a normal event.
    if (invocation.edge === 'before') {
      if (seenBefore) throw failArrival('duplicate fixture barrier edge');
      seenBefore = true;
    } else {
      if (seenAfterCommit) throw failArrival('duplicate fixture barrier edge');
      if (!seenBefore) throw failArrival('fixture barrier commit before transaction start');
      seenAfterCommit = true;
    }
    if (invocation.edge !== spec.edge) return;
    if (consumed) throw failArrival('duplicate fixture barrier edge');
    consumed = true;
    clearArrivalTimer();
    resolveArrived();

    if (spec.action === 'pause') {
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          releaseWait,
          new Promise<never>((_, reject) => {
            timeoutId = setTimeout(() => {
              reject(
                new FixtureBarrierError('fixture barrier deadline exceeded without release'),
              );
            }, FIXTURE_BARRIER_DEADLINE_MS);
          }),
        ]);
      } finally {
        if (timeoutId !== undefined) {
          clearTimeout(timeoutId);
        }
      }
      return;
    }

    if (spec.action === 'suppress-ack' && spec.edge === 'after-commit') {
      throw new DatabaseTransactionError(
        'commit-unknown',
        'fixture caller acknowledgement suppressed',
      );
    }

    throw new FixtureBarrierError('unsupported fixture barrier action for edge');
  };

  return {
    spec,
    get arrived() {
      if (!consumed && arrivalFailure === undefined && arrivalTimer === undefined) {
        arrivalTimer = setTimeout(() => {
          failArrival('fixture barrier arrival deadline exceeded');
        }, FIXTURE_BARRIER_DEADLINE_MS);
      }
      return arrived;
    },
    release,
    assertTriggered,
    awaitGate,
  };
}
