/** One field of a thrown value of unknown shape; `undefined` when it is not an object. */
export function errorField(error: unknown, key: string): unknown {
  return typeof error === 'object' && error !== null
    ? Reflect.get(error, key)
    : undefined;
}
