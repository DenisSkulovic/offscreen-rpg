/** A copy of `value` without one member. */
export function omit<T extends object, K extends keyof T>(
  value: T,
  key: K,
): Omit<T, K> {
  const { [key]: _removed, ...rest } = value;
  return rest;
}
