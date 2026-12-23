/** The id of an expandable Stripe field, whether it came as an id or an object. */
export function idOf(
  value: string | { id: string } | null | undefined,
): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return typeof value === 'string' ? value : value.id;
}
