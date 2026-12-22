// One valid private admin profile of a checkout, and what that checkout expects.
const PROJECT = 'offscreen-0123456789abcdef';
export const ID = '3f0c6a52-8d1e-4b7a-9c53-1a2b3c4d5e6f';
export const PASSWORD = 'a'.repeat(43);
export const expected = {
  environment: PROJECT,
  cookiePrefix: PROJECT,
  runtimeDatabaseUrl: `postgresql://game_runtime:${PASSWORD}@127.0.0.1:5433/game`,
};
export const values = {
  ADMIN_PROJECT: PROJECT,
  ADMIN_USER_ID: 'owner-1',
  ADMIN_DESIGNATION_ID: ID,
  ADMIN_EXPIRES_AT: '2026-12-15T10:00:00.000Z',
  ADMIN_DATABASE_URL: `postgresql://game_admin_allowance:${PASSWORD}@127.0.0.1:5433/game`,
};
export const file = (changes: Record<string, string> = {}) =>
  Object.entries({ ...values, ...changes })
    .map(([key, value]) => `${key}=${value}\n`)
    .join('');
