/** A text that is no exact decimal amount. Its message never repeats that text. */
export class MoneyFormatError extends Error {
  override readonly name = 'MoneyFormatError';

  constructor(reason: string) {
    super(`Invalid decimal amount: ${reason}`);
  }
}
