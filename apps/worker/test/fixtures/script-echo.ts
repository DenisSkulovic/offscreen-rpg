// A script module that answers what it was given (WRK-50).
export const script = (wire: Uint8Array<ArrayBuffer>): Response =>
  new Response(wire);
export const generation = (id: string, signal: AbortSignal): Response =>
  new Response(signal.aborted ? `${id} stopped` : id);
