export type TransportRefusal =
  'url' | 'method' | 'request-size' | 'permit' | 'redirect' | 'response-size';

export class TransportRefused extends Error {
  constructor(readonly reason: TransportRefusal) {
    super(`transport refused: ${reason}`);
    this.name = 'TransportRefused';
  }
}

/** Thrown by a capturing `fetch` after it stored the serialized request; nothing was sent. */
export class WireCaptured extends Error {
  constructor() {
    super('wire captured');
    this.name = 'WireCaptured';
  }
}
