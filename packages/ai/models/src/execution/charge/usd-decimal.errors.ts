export class DecimalLexemeError extends Error {
  override readonly name = 'DecimalLexemeError';

  constructor(reason: string) {
    super(`invalid USD decimal lexeme: ${reason}`);
  }
}
