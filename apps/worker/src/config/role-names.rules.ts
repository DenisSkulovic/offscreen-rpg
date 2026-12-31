// Which of the compiled roles a process runs.

/**
 * The roles that `value` names, in the order they are compiled: names separated by commas, or `all`.
 * Undefined for an empty value, an unknown name or a name given twice (WRK-1).
 */
export function chooseRoles<T extends string>(
  value: string,
  compiled: readonly T[],
): readonly T[] | undefined {
  if (value === 'all') {
    return compiled;
  }
  const names = value.split(',');
  const chosen = compiled.filter((name) => names.includes(name));
  return chosen.length === names.length ? chosen : undefined;
}
