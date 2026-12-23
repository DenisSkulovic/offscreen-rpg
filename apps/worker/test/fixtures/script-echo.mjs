// A script module that answers what it was given (WRK-50).
export const script = (wire) => new Response(wire);
export const generation = (id) => new Response(id);
