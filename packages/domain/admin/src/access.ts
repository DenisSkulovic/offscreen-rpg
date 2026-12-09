import {
  adminGrantsSchema,
  environmentSchema,
  type AdminAction,
  type AdminGrant,
} from './schemas.js';
import type { ReportFailure } from './failures.js';

/* Who may do what, and the answers given when they may not. */

/** The host's fresh look at the request's own session. */
export type SessionCheck =
  'current' | 'changed' | 'unauthenticated' | 'unavailable';

/** Built by the host from its verified session, never from request input. */
export type AdminCaller = Readonly<{
  actorId: string;
  recheckSession: () => Promise<SessionCheck>;
}>;

/** The API's refusal codes, so the host only has to pick the HTTP status. */
export type AdminRefusalCode =
  | 'invalid_request'
  | 'unauthenticated'
  | 'forbidden'
  | 'not_available'
  | 'web_owner_changed'
  | 'unavailable'
  /** A change may or may not have been saved. */
  | 'outcome_unknown'
  | 'allowance_revision_mismatch'
  | 'allowance_command_conflict'
  | 'allowance_unavailable';

export type AdminRefusal = Readonly<{ ok: false; code: AdminRefusalCode }>;
export type AdminResult<T> = Readonly<{ ok: true; value: T }> | AdminRefusal;

export const succeeded = <T>(value: T): AdminResult<T> => ({
  ok: true,
  value,
});
export const refused = (code: AdminRefusalCode): AdminRefusal => ({
  ok: false,
  code,
});

/** One permission: an action on one user, or `control.enter` on nobody. */
export type Permission = Readonly<{
  action: AdminAction;
  resourceUserId: string | null;
}>;

export const ENTER_CONTROL: Permission = {
  action: 'control.enter',
  resourceUserId: null,
};

/**
 * The trusted grants of one environment, copied and frozen. Throws on a malformed
 * list. A grant stops working at the instant it expires.
 */
export function createAccessRules(
  environment: string,
  grants: readonly AdminGrant[],
  now: () => Date,
  reportFailure: ReportFailure = () => {},
) {
  environmentSchema.parse(environment);
  const trusted = adminGrantsSchema
    .parse(grants)
    .map((grant) => Object.freeze(grant));
  if (trusted.some((grant) => grant.environment !== environment)) {
    throw new Error('A staff grant belongs to another environment');
  }

  const unexpiredGrantsOf = (actorId: string) => {
    const time = now().getTime();
    return trusted.filter(
      (grant) =>
        grant.actorUserId === actorId && time < Date.parse(grant.expiresAt),
    );
  };
  const findGrant = (actorId: string, { action, resourceUserId }: Permission) =>
    unexpiredGrantsOf(actorId).find(
      (grant) =>
        grant.action === action && grant.resourceUserId === resourceUserId,
    );

  return {
    findGrant,
    unexpiredGrantsOf,

    /** Check again, right before releasing a result or starting a change. */
    async whyNoLongerAllowed(
      caller: AdminCaller,
      permissions: readonly Permission[],
    ): Promise<AdminRefusalCode | undefined> {
      let session: SessionCheck;
      let failure: unknown;
      try {
        session = await caller.recheckSession();
      } catch (error) {
        session = 'unavailable';
        failure = error;
      }
      if (session === 'unavailable') {
        reportFailure('session-check', failure);
      }
      if (session === 'changed') {
        return 'web_owner_changed';
      }
      if (session === 'unauthenticated') {
        return 'unauthenticated';
      }
      if (session !== 'current') {
        return 'unavailable';
      }
      for (const permission of permissions) {
        if (!findGrant(caller.actorId, permission)) {
          return permission.action === 'control.enter'
            ? 'forbidden'
            : 'not_available';
        }
      }
      return undefined;
    },
  };
}

export type AccessRules = ReturnType<typeof createAccessRules>;
