export class DecimalLexemeError extends Error {
  constructor(reason: string) {
    super(`invalid USD decimal lexeme: ${reason}`);
    this.name = 'DecimalLexemeError';
  }
}
