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
