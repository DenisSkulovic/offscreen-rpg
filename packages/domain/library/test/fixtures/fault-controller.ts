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
  awaitGate: (invocation: FixtureBarrierInvocation) => Promise<void>;
}>;

export function createFiniteBarrierController(spec: FiniteBarrierSpec): FiniteBarrierController {
  let consumed = false;
  let released = false;

  let resolveRelease!: () => void;
  const releaseWait = new Promise<void>((resolve) => {
    resolveRelease = resolve;
  });

  let resolveArrived!: () => void;
  const arrived = new Promise<void>((resolve) => {
    resolveArrived = resolve;
  });

  const release = (): void => {
    if (released) {
      return;
    }
    released = true;
    resolveRelease();
    resolveArrived();
  };

  const awaitGate = async (invocation: FixtureBarrierInvocation): Promise<void> => {
    const matches =
      invocation.scenarioId === spec.scenarioId &&
      invocation.policyName === spec.policyName &&
      invocation.ordinal === spec.ordinal;
    if (!matches) {
      return;
    }
    if (invocation.edge !== spec.edge) {
      throw new FixtureBarrierError('wrong fixture barrier edge');
    }
    if (consumed) {
      throw new FixtureBarrierError('duplicate fixture barrier edge');
    }
    consumed = true;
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

  return { spec, arrived, release, awaitGate };
}