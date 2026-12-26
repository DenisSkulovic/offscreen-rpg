// A script module with only one of its answers callable (WRK-83).
export const script = (): Response => new Response();
export const generation = 2;
