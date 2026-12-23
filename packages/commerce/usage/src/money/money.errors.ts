export class MoneyFormatError extends Error {
  constructor(reason: string) {
    // The rejected text is deliberately not echoed.
    super(`Invalid decimal amount: ${reason}`);
    this.name = 'MoneyFormatError';
  }
}
