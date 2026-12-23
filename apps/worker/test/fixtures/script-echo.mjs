// A script module that answers what it was given (WRK-50).
export const script = (wire) => new Response(wire);
export const generation = (id, signal) =>
  new Response(signal.aborted ? `${id} stopped` : id);
