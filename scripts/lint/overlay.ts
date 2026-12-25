// Oxlint's own objects cannot be changed, and a rule of an ESLint plugin may need one that answers
// differently.

/** `target` with some members replaced; Oxlint's own objects cannot be changed or copied. */
export function overlay<Target extends object>(
  target: Target,
  replaced: Readonly<Record<string, unknown>>,
): Target {
  // A copy as its target: a proxy may not answer differently for a member its target cannot change.
  return new Proxy(
    { ...target },
    {
      has: (_, name) =>
        Reflect.has(replaced, name) || Reflect.has(target, name),
      get: (_, name) => {
        if (typeof name === 'string' && Object.hasOwn(replaced, name)) {
          return replaced[name];
        }
        const value: unknown = Reflect.get(target, name, target);
        return typeof value === 'function'
          ? (...given: unknown[]): unknown =>
              Reflect.apply(value, target, given)
          : value;
      },
    },
  );
}
