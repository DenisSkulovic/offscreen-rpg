import {
  adminGrantsSchema,
  environmentSchema,
  type AdminAction,
  type AdminGrant,
  type AdminRefusalCode,
} from '../schemas/index.js';
import type { SessionCheck } from './admin-result.types.js';

/* Which grant covers what, and what a lapsed one or an ended session answers. */

/** One permission: an action on one user, or `control.enter` on nobody. */
export type Permission = Readonly<{
  action: AdminAction;
  resourceUserId: string | null;
}>;

export type GrantedAction = Exclude<AdminAction, 'control.enter'>;

/** The grants of one environment, as the local profile gives them. */
export type Designation = Readonly<{
  environment: string;
  grants: readonly AdminGrant[];
}>;

const EVERY_ACCOUNT_ACTIONS: readonly AdminAction[] = [
  'account.usage.read',
  'account.allowance.set',
];

export const ENTER_CONTROL: Permission = {
  action: 'control.enter',
  resourceUserId: null,
};

/** The grants, copied and frozen. Throws on a malformed list or another environment's. */
export function trustGrants({ environment, grants }: Designation): Designation {
  environmentSchema.parse(environment);
  const trusted = adminGrantsSchema
    .parse(grants)
    .map((grant) => Object.freeze(grant));
  if (trusted.some((grant) => grant.environment !== environment)) {
    throw new Error('A staff grant belongs to another environment');
  }
  return { environment, grants: trusted };
}

/** A grant stops working at the instant it expires. */
export function listUnexpiredGrants(
  grants: readonly AdminGrant[],
  actorId: string,
  now: Date,
): AdminGrant[] {
  return grants.filter(
    (grant) =>
      grant.actorUserId === actorId &&
      now.getTime() < Date.parse(grant.expiresAt),
  );
}

/** A local grant with no target covers every account for the every-account actions. */
export const coversPermission = (
  grant: AdminGrant,
  { action, resourceUserId }: Permission,
): boolean =>
  grant.action === action &&
  (grant.resourceUserId === resourceUserId ||
    (grant.resourceUserId === null && EVERY_ACCOUNT_ACTIONS.includes(action)));

/** Why a session answer no longer allows anything, or undefined while it is current. */
export function toSessionRefusal(
  session: SessionCheck,
): AdminRefusalCode | undefined {
  if (session === 'current') {
    return undefined;
  }
  if (session === 'changed') {
    return 'web_owner_changed';
  }
  // Anything else a host may answer refuses.
  return session === 'unauthenticated' ? 'unauthenticated' : 'unavailable';
}

export const toLapsedRefusal = ({ action }: Permission): AdminRefusalCode =>
  action === 'control.enter' ? 'forbidden' : 'not_available';

/** The summary grants by the one user each names. */
export const mapSummaryGrants = (
  grants: readonly AdminGrant[],
): Map<string, AdminGrant> =>
  new Map(
    grants.flatMap((grant) =>
      grant.action === 'account.summary.read' && grant.resourceUserId !== null
        ? [[grant.resourceUserId, grant] as const]
        : [],
    ),
  );
