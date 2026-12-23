export class CodecBusyError extends Error {
  constructor() {
    super('codec admission queue is full');
    this.name = 'CodecBusyError';
  }
}

export class CorruptContentError extends Error {
  constructor(reason: string, options?: ErrorOptions) {
    super(`corrupt content: ${reason}`, options);
    this.name = 'CorruptContentError';
  }
}
