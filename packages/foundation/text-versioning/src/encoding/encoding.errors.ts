/** The admission queue is full: the call did no work and may be made again later. */
export class CodecBusyError extends Error {
  override readonly name = 'CodecBusyError';

  constructor() {
    super('codec admission queue is full');
  }
}

/** Stored frames do not give back the text whose digest was recorded. */
export class CorruptContentError extends Error {
  override readonly name = 'CorruptContentError';

  constructor(reason: string, options?: ErrorOptions) {
    super(`corrupt content: ${reason}`, options);
  }
}
