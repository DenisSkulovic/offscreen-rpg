// A checkout set up for local Admin, whose files are answered here instead of read.
import { createHash } from 'node:crypto';
import { expectedAllowanceRights } from '@offscreen/admin';

const CHECKOUT = '/checkout';
const PROJECT = `offscreen-${createHash('sha256').update(CHECKOUT).digest('hex').slice(0, 16)}`;
const PROFILE = `${CHECKOUT}/.env.admin`;
const DATABASE_URL = 'postgresql://game_runtime:x@127.0.0.1:5432/game';
const ADMIN_URL = `postgresql://game_admin_allowance:${'a'.repeat(43)}@127.0.0.1:5432/game`;
const GRANTS = `GRANT CONNECT ON DATABASE game TO game_admin_allowance;
GRANT USAGE ON SCHEMA public TO game_admin_allowance;
GRANT SELECT (id, user_id) ON usage_account TO game_admin_allowance;
GRANT UPDATE (version) ON usage_limit TO game_admin_allowance;
`;

/** `readProfile` answers the accepted profile unless a test refuses it. */
export function stubbedCheckout() {
  const files = {
    asked: [],
    checkout: CHECKOUT,
    realPath: () => CHECKOUT,
    readProfile: (...args) => {
      files.asked.push(args);
      return {
        userId: 'user-1',
        designationId: '11111111-1111-4111-8111-111111111111',
        expiresAt: '2999-01-01T00:00:00.000Z',
        databaseUrl: ADMIN_URL,
        grants: [],
      };
    },
    readGrants: () => GRANTS,
  };
  return {
    ARGV: ['--environment', PROJECT, '--profile', PROFILE],
    ENV: {
      NODE_ENV: 'development',
      DATABASE_URL,
      ADMIN_DATABASE_URL: ADMIN_URL,
    },
    PROJECT,
    PROFILE,
    /** What PostgreSQL reports for a login that holds exactly the grants. */
    RIGHTS: expectedAllowanceRights(GRANTS),
    files,
  };
}
