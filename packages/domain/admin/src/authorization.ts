import { randomUUID } from 'node:crypto';
import type { Db, Executor } from '@offscreen/db';
import type { AdministrationServices } from '@offscreen/usage/administration';
import { unexpiredAtDatabase, writeAccessAudit } from './db/queries.js';
import type { ReportFailure } from './failures.js';
import {
  adminGrantsSchema,
  environmentSchema,
  type AdminAction,
  type AdminGrant,
} from './schemas.js';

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
  | 'allowance_unavailable'
  | 'freeze_revision_mismatch'
  | 'freeze_command_conflict';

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

const EVERY_ACCOUNT_ACTIONS: readonly AdminAction[] = [
  'account.usage.read',
  'account.allowance.set',
];

export const ENTER_CONTROL: Permission = {
  action: 'control.enter',
  resourceUserId: null,
};

/** Why the request's session no longer allows anything, or undefined while it is current. */
async function sessionRefusal(
  caller: AdminCaller,
  reportFailure: ReportFailure,
): Promise<AdminRefusalCode | undefined> {
  let session: SessionCheck;
  try {
    session = await caller.recheckSession();
  } catch (error) {
    reportFailure('session-check', error);
    return 'unavailable';
  }
  if (session === 'current') {
    return undefined;
  }
  if (session === 'changed') {
    return 'web_owner_changed';
  }
  if (session === 'unauthenticated') {
    return 'unauthenticated';
  }
  reportFailure('session-check', undefined);
  return 'unavailable';
}

/** A local grant with no target covers every account for the every-account actions. */
const covers = (
  grant: AdminGrant,
  { action, resourceUserId }: Permission,
): boolean =>
  grant.action === action &&
  (grant.resourceUserId === resourceUserId ||
    (grant.resourceUserId === null && EVERY_ACCOUNT_ACTIONS.includes(action)));

/**
 * The trusted grants of one environment, copied and frozen. Throws on a malformed
 * list. A grant stops working at the instant it expires.
 */
export function createAccessRules(
  environment: string,
  grants: readonly AdminGrant[],
  now: () => Date,
  reportFailure: ReportFailure,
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
  const findGrant = (actorId: string, permission: Permission) =>
    unexpiredGrantsOf(actorId).find((grant) => covers(grant, permission));

  return {
    findGrant,
    unexpiredGrantsOf,

    /** Whether the shell and the exact grant are both unexpired by the database clock. */
    async currentAtDatabase(
      executor: Executor,
      actorId: string,
      permission: Permission,
    ): Promise<boolean> {
      const shell = findGrant(actorId, ENTER_CONTROL);
      const exact = findGrant(actorId, permission);
      if (!shell || !exact) {
        return false;
      }
      return unexpiredAtDatabase(executor, [shell.expiresAt, exact.expiresAt]);
    },

    /** Check again, right before releasing a result or starting a change. */
    async whyNoLongerAllowed(
      caller: AdminCaller,
      permissions: readonly Permission[],
    ): Promise<AdminRefusalCode | undefined> {
      const refusal = await sessionRefusal(caller, reportFailure);
      if (refusal) {
        return refusal;
      }
      const lapsed = permissions.find(
        (permission) => !findGrant(caller.actorId, permission),
      );
      if (!lapsed) {
        return undefined;
      }
      return lapsed.action === 'control.enter' ? 'forbidden' : 'not_available';
    },
  };
}

type AccessRules = ReturnType<typeof createAccessRules>;

/** What every Admin operation works with, fixed for the life of the process. */
export type AdminDependencies = Readonly<{
  /** The ordinary runtime database: AuthN reads and audit inserts. */
  db: Db;
  /** The `game_admin_allowance` login: Usage reads and account limit changes. */
  usageDb: Db;
  usage: AdministrationServices;
  environment: string;
  access: AccessRules;
  now: () => Date;
}>;

type GrantedAction = Exclude<AdminAction, 'control.enter'>;

/**
 * A staff member asked about a user they may not touch, or who does not exist.
 * The audit row does not name that user, and the answer hides which it was.
 */
export async function refuseTarget(
  { db, environment }: AdminDependencies,
  caller: AdminCaller,
  action: GrantedAction,
  shell: AdminGrant,
): Promise<AdminRefusal> {
  await writeAccessAudit(db, environment, [
    {
      actorUserId: caller.actorId,
      action,
      outcome: 'denied',
      coverage: 'denial',
      designationId: shell.designationId,
      subjectUserId: null,
      correlationId: randomUUID(),
    },
  ]);
  return refused('not_available');
}

/**
 * The control shell and one grant with no target. The refusal is not audited: no user was
 * named, so there is nothing to conceal.
 */
export function checkUntargeted(
  { access }: AdminDependencies,
  caller: AdminCaller,
  action: GrantedAction,
) {
  if (!access.findGrant(caller.actorId, ENTER_CONTROL)) {
    return refused('forbidden');
  }
  const permission: Permission = { action, resourceUserId: null };
  const grant = access.findGrant(caller.actorId, permission);
  return grant
    ? { ok: true as const, grant, permission }
    : refused('not_available');
}

/** The grants for one action on one user. Nothing about the user is read yet. */
export async function checkTarget(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  action: GrantedAction,
  targetUserId: string,
) {
  const { access } = dependencies;
  const shell = access.findGrant(caller.actorId, ENTER_CONTROL);
  if (!shell) {
    return refused('forbidden');
  }
  const permission: Permission = { action, resourceUserId: targetUserId };
  const grant = access.findGrant(caller.actorId, permission);
  if (!grant) {
    return refuseTarget(dependencies, caller, action, shell);
  }
  return { ok: true as const, shell, grant, permission };
}
