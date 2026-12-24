/** The caller stubbed what its case uses; the proxy below refuses the rest. */
const complete = <T extends object>(parts: Partial<T>): parts is T =>
  typeof parts === 'object';

/**
 * A `T` that has only the given members. Reading any other member fails the case by name, so a
 * stub never answers `undefined` for a call its author did not expect.
 */
export function stub<T extends object>(parts: Partial<T>): T {
  const strict = new Proxy(parts, {
    get(target, key, receiver): unknown {
      // Promises, assertions and inspection look for members no stub has.
      if (typeof key === 'string' && !(key in target) && !PROBES.has(key)) {
        throw new Error(`a member this case did not stub was read: ${key}`);
      }
      return Reflect.get(target, key, receiver);
    },
  });
  if (!complete<T>(strict)) {
    throw new Error('a stub is made of an object');
  }
  return strict;
}

// Nest looks for its shutdown and startup hooks on every provider it is given.
const PROBES = new Set([
  'then',
  'toJSON',
  'constructor',
  'inspect',
  'onModuleInit',
  'onApplicationBootstrap',
  'onModuleDestroy',
  'beforeApplicationShutdown',
  'onApplicationShutdown',
]);
