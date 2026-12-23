/** The effect id on its way to one operation's port: always off the consumer path, and a failing port never reaches it. */
export class EffectIdPort {
  private reportedFromStream = false;

  constructor(
    private readonly port: ((id: string) => void | Promise<void>) | undefined,
  ) {}

  report(id: string): void {
    const port = this.port;
    if (port === undefined) {
      return;
    }
    queueMicrotask(() => {
      try {
        void Promise.resolve(port(id)).catch(() => undefined);
      } catch {
        // an effect-id port failure never reaches the step
      }
    });
  }

  /** Reports the first non-empty `response-metadata` id without touching or delaying the stream. */
  reportFromStream(part: {
    readonly type: string;
    readonly id?: unknown;
  }): void {
    if (
      this.reportedFromStream ||
      part.type !== 'response-metadata' ||
      typeof part.id !== 'string' ||
      part.id === ''
    ) {
      return;
    }
    this.reportedFromStream = true;
    this.report(part.id);
  }
}
