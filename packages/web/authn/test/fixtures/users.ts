export function currentUser(change: { name?: string; email?: string } = {}) {
  return {
    id: 'u1',
    name: 'Ada',
    email: 'ada@example.com',
    ownerTag: `v1.player.${'a'.repeat(64)}`,
    accountTag: `v1.account.${'c'.repeat(64)}`,
    ...change,
  };
}

/** The closure of `currentUser`, which can still be restored unless a case says otherwise. */
export function closure(change: { restorableUntil?: string } = {}) {
  const { name, email, ownerTag, accountTag } = currentUser();
  return {
    name,
    email,
    ownerTag,
    accountTag,
    closedAt: '2026-12-01T10:00:00.000Z',
    restorableUntil: '2999-01-01T00:00:00.000Z',
    ...change,
  };
}
