// Signatures only, for the specification to load; not built.
export class SettlementRepeatState {
  constructor(
    readonly clock: () => Date,
    readonly deadline: number,
    readonly signal: AbortSignal,
  ) {}

  waitForNextTry(): Promise<boolean> {
    return Promise.reject(new Error('not built'));
  }
}
