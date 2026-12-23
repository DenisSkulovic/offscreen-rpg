// One operator of one checkout, its grants and what a case needs to name them.
import type {
  AdminCaller,
  SessionCheck,
} from '../../src/access/admin-result.types.js';
import type { AdminAction, AdminGrant } from '../../src/schemas/index.js';

export const ENVIRONMENT = 'offscreen-0123456789abcdef';
export const ID = '3f0c6a52-8d1e-4b7a-9c53-1a2b3c4d5e6f';
export const COMMAND_ID = '7b9d2e14-5c3a-4f8e-a1b2-0c9d8e7f6a5b';
export const NOW = new Date('2026-12-08T10:00:00.000Z');
export const LATER = '2026-12-09T10:00:00.000Z';

export const grant = (
  action: AdminAction,
  resourceUserId: string | null,
  extra: Partial<AdminGrant> = {},
): AdminGrant => ({
  designationId: ID,
  actorUserId: 'staff',
  action,
  resourceUserId,
  environment: ENVIRONMENT,
  purpose: 'local-development-administration',
  expiresAt: LATER,
  ...extra,
});

export const enter = grant('control.enter', null);

export const allOn = (userId: string) => [
  grant('account.summary.read', userId),
  grant('account.usage.read', userId),
  grant('account.allowance.set', userId),
];

/** The grants with no target: every account, and the platform. */
export const everyAccount = [
  enter,
  grant('account.usage.read', null),
  grant('account.allowance.set', null),
  grant('platform.freeze.set', null),
];

export const code = (result: { ok: boolean; code?: string }) =>
  result.ok ? 'ok' : result.code;

/** A host whose session answers these in turn, then `current`. */
export function callerWith(
  sessions: SessionCheck[] = [],
  events: string[] = [],
): AdminCaller {
  const answers = [...sessions];
  return {
    actorId: 'staff',
    recheckSession() {
      events.push('session');
      return Promise.resolve(answers.shift() ?? 'current');
    },
  };
}
