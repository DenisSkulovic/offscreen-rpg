/**
 * Ordinary named access: any current member of an ordinary collection may read retained
 * editions; a retired collection is inspectable by owners only. A non-member and a
 * missing collection are indistinguishable. Public access is held.
 */
export function canRead(
  root: { readonly retiredAt: string | null },
  role: string | undefined,
): boolean {
  if (role === undefined) {
    return false;
  }
  return root.retiredAt === null || role === 'owner';
}
