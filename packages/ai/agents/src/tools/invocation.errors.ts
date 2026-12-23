/** The owner's positive proof of a refusal. Trusted only when the sink says known-no-effect (or for reads). */
export class LocalToolRefusal extends Error {
  constructor(
    readonly refusal: 'recoverable' | 'denied' | 'failed',
    readonly code: string,
    readonly detail?: string,
  ) {
    super(code);
    this.name = 'LocalToolRefusal';
  }
}
