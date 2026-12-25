/** The id of an expandable Stripe field, `null` as in the column it is written to. */
export function idOf(
  value: string | { readonly id: string } | null | undefined,
): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return typeof value === 'string' ? value : value.id;
}
