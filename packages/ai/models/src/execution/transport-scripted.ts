// Scripted transport sender (DUR §10). Loaded only by `createTransport({kind: 'scripted'})` through a dynamic
// `import()`, so a live transport never reaches this module. The script receives the exact request bytes that
// passed the permit and answers with a `Response`; it never reaches a network.

export type WireScript = (wire: Uint8Array) => Response | Promise<Response>;

export function createScriptedSender(
  script: WireScript,
): (wire: Uint8Array, signal: AbortSignal) => Promise<Response> {
  if (typeof script !== 'function') {
    throw new TypeError('scripted transport needs a script function');
  }
  return async (wire, signal) => {
    if (signal.aborted) {
      throw signal.reason ?? new DOMException('aborted', 'AbortError');
    }
    const response = await script(wire);
    if (!(response instanceof Response)) {
      throw new TypeError('script must return a Response');
    }
    return response;
  };
}
