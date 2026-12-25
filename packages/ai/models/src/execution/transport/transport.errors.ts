export type TransportRefusal =
  'url' | 'method' | 'request_size' | 'permit' | 'response_size';

export class TransportRefusedError extends Error {
  override readonly name = 'TransportRefusedError';

  constructor(readonly code: TransportRefusal) {
    super(`transport refused: ${code}`);
  }
}

/** Thrown by a capturing `fetch` after it stored the serialized request; nothing was sent. */
export class WireCapturedError extends Error {
  override readonly name = 'WireCapturedError';

  constructor() {
    super('wire captured');
  }
}
