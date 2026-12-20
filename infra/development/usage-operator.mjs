// The local operator's Usage actions: scripted and live limits, live accounts and the
// resolution of a held live attempt. Used by the `pnpm dev:play` provisioning and recovery
// scripts, which log in as the migrator (the only login besides local Admin that may set
// limits), and by the end-to-end stack. Each action takes the built
// `@offscreen/usage/administration` module and a database, and writes in one Usage finance
// transaction. Existing limits are never changed here; Admin changes them.
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { stdin as input, stdout as output } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';

const USD = 1_000_000n;

/** Simulated money for scripted stories: 1000 USD for the platform, in total and per day; 20 USD per account. */
const SCRIPTED = {
  platform: { lifetime: 1000n * USD, day: 1000n * USD },
  account: 20n * USD,
};
/** The real money the owner approved for live stories: 1 USD for the platform, in total and per day. */
const LIVE_PLATFORM = { lifetime: USD, day: USD };
const WINDOWS = ['lifetime', 'day'];
/** What the operator's limits count: all usage, the mandatory scope. */
const ALL_USAGE = { source: null, provider: null, item: null };

const SCRIPTED_ACTOR = {
  operatorId: 'operator-development',
  reason: 'local scripted story provisioning',
};
const LIVE_ACTOR = {
  operatorId: 'operator-live-bootstrap',
  reason: 'local live account provisioning',
};
const ACTIVATE_ACTOR = {
  operatorId: 'operator-live-activate',
  reason: 'local live activation',
};

/** The migrator's database (from `DATABASE_URL`) and the built administration module. */
export async function openUsage(root) {
  const load = (path) => import(pathToFileURL(join(root, path)).href);
  const { createDatabase, readDatabaseConfig } = await load(
    'packages/foundation/db/dist/src/index.js',
  );
  const usage = await load(
    'packages/commerce/usage/dist/src/account-administration.js',
  );
  const database = createDatabase(
    readDatabaseConfig({ ...process.env, DB_POOL_MAX: '1' }),
    () => undefined,
  );
  return { usage, db: database.db, close: () => database.close() };
}

/** Runs `body` in one finance transaction; anything thrown in it rolls everything back. */
async function inTransaction(usage, db, body) {
  const result = await usage.financeTransaction(db, body);
  if (result.status !== 'committed') {
    throw new Error(
      `Usage transaction ${result.status}${result.reason ? `: ${result.reason}` : ''}`,
    );
  }
  return result.value;
}

/** Sets a limit where its mode, scope and window has none. Returns whether it set one. */
async function setLimitIfAbsent(usage, tx, fin, limit, actor) {
  const result = await usage.setLimit(tx, fin, {
    changeId: randomUUID(),
    expectedVersion: null,
    scope: ALL_USAGE,
    ...limit,
    ...actor,
  });
  if (result.status === 'set') return true;
  // `expectedVersion: null` asserts there is no limit yet; a mismatch means there is one.
  if (result.status === 'denied' && result.reason === 'version_mismatch') {
    return false;
  }
  throw new Error(`Usage setLimit: ${result.reason ?? result.status}`);
}

const scriptedAccountLimit = (accountId) => ({
  mode: 'scripted',
  accountId,
  window: 'lifetime',
  amountMicrousd: SCRIPTED.account,
});

/** The platform's all-usage limits in one mode, by window, through Usage's platform read. */
async function readPlatformLimits(usage, db, mode) {
  const { limits } = await usage.readPlatformLimits(db, { mode });
  return Object.fromEntries(
    limits
      .filter(
        (l) =>
          l.scope.source === null &&
          l.scope.provider === null &&
          l.scope.item === null,
      )
      .map((l) => [l.window, l.limitMicrousd]),
  );
}

/**
 * `provision-scripted`: the scripted platform limits and, for every enabled account, its
 * scripted allowance, where absent. Live is never touched. Returns how many limits it set.
 */
export function provisionScripted(usage, db) {
  return inTransaction(usage, db, async (tx, fin) => {
    let set = 0;
    for (const window of WINDOWS) {
      const limit = {
        mode: 'scripted',
        accountId: null,
        window,
        amountMicrousd: SCRIPTED.platform[window],
      };
      if (await setLimitIfAbsent(usage, tx, fin, limit, SCRIPTED_ACTOR))
        set += 1;
    }
    const { rows } = await tx.execute(
      'select id::text as id from usage_account where enabled order by id',
    );
    for (const { id } of rows) {
      const limit = scriptedAccountLimit(id);
      if (await setLimitIfAbsent(usage, tx, fin, limit, SCRIPTED_ACTOR))
        set += 1;
    }
    return set;
  });
}

/** For the end-to-end stack: a fresh user's enabled account with its scripted allowance. */
export function fundScriptedAccount(usage, db, userId) {
  return inTransaction(usage, db, async (tx, fin) => {
    const account = await usage.createAccount(tx, fin, userId);
    if (account.status !== 'account')
      throw new Error(`Usage createAccount: ${account.reason}`);
    await usage.setAccountEnabled(tx, fin, {
      accountId: account.accountId,
      enabled: true,
    });
    const limit = scriptedAccountLimit(account.accountId);
    await setLimitIfAbsent(usage, tx, fin, limit, SCRIPTED_ACTOR);
    return account.accountId;
  });
}

/**
 * `provision-live`: the user's account, created and enabled when there is none, with a zero
 * live allowance, and its scripted allowance once scripted play is provisioned. An existing
 * account and its limits are kept; a disabled account is refused, never enabled here. No
 * platform limit is set, so live spending stays impossible until `activate-live`.
 */
export async function provisionLive(usage, db, userId) {
  // Read before the finance lock: an account Admin creates in between would be enabled here.
  const before = await usage.readAccountUsage(db, { userId, mode: 'live' });
  if (before.status === 'account' && !before.enabled) {
    throw new Error(
      'the Usage account for that user is disabled; enable it deliberately first',
    );
  }
  return inTransaction(usage, db, async (tx, fin) => {
    const account = await usage.createAccount(tx, fin, userId);
    if (account.status !== 'account')
      throw new Error(`Usage createAccount: ${account.reason}`);
    const { accountId } = account;
    if (!account.enabled) {
      await usage.setAccountEnabled(tx, fin, { accountId, enabled: true });
    }
    const limits = [
      { mode: 'live', accountId, window: 'lifetime', amountMicrousd: 0n },
    ];
    const scripted = await readPlatformLimits(usage, tx, 'scripted');
    if (scripted.lifetime !== undefined) {
      limits.push(scriptedAccountLimit(accountId));
    }
    let limitsSet = 0;
    for (const limit of limits) {
      if (await setLimitIfAbsent(usage, tx, fin, limit, LIVE_ACTOR))
        limitsSet += 1;
    }
    return { accountId, created: before.status !== 'account', limitsSet };
  });
}

/** The live platform limits there are, by window. */
export function readLivePlatformLimits(usage, db) {
  return readPlatformLimits(usage, db, 'live');
}

/** The approved live platform amounts for the windows that have no limit yet. */
export function missingLivePlatformLimits(existing) {
  return Object.fromEntries(
    WINDOWS.filter((w) => existing[w] === undefined).map((w) => [
      w,
      LIVE_PLATFORM[w],
    ]),
  );
}

/** What the operator approves: this database and the live platform amounts to set. */
export function activationDigest(target, amounts) {
  const body = {
    target,
    amounts: Object.fromEntries(
      Object.entries(amounts).map(([w, a]) => [w, String(a)]),
    ),
  };
  return createHash('sha256').update(JSON.stringify(body)).digest('hex');
}

/**
 * `activate-live`: the live platform limits, at the approved amounts, where absent. This is
 * what makes live spending possible. Existing limits are kept. Returns the windows it set.
 */
export function activateLive(usage, db) {
  return inTransaction(usage, db, async (tx, fin) => {
    const set = [];
    for (const window of WINDOWS) {
      const limit = {
        mode: 'live',
        accountId: null,
        window,
        amountMicrousd: LIVE_PLATFORM[window],
      };
      if (await setLimitIfAbsent(usage, tx, fin, limit, ACTIVATE_ACTOR))
        set.push(window);
    }
    return set;
  });
}

/** The one live OpenRouter attempt with this generation id as effect id, if it is held (authorized, unsettled). */
export async function findHeldAttempt(usage, db, effectId) {
  const { rows } = await db.$client.query(
    `select id::text as "attemptId", operation_id::text as "operationId"
     from usage_attempt where effect_id = $1`,
    [effectId],
  );
  if (rows.length !== 1) {
    throw new Error(
      rows.length === 0
        ? `no usage attempt has effect id ${effectId}`
        : `several usage attempts have effect id ${effectId}; resolve them by hand`,
    );
  }
  const operation = await usage.readOperation(db, {
    operationId: rows[0].operationId,
  });
  const attempt = operation?.attempts.find(
    (a) => a.attemptId === rows[0].attemptId,
  );
  if (attempt === undefined)
    throw new Error('the usage attempt could not be read');
  if (operation.mode !== 'live') throw new Error('that is not a live attempt');
  if (attempt.provider !== 'openrouter') {
    throw new Error(
      `the attempt was billed by ${attempt.provider}, not openrouter`,
    );
  }
  if (attempt.host === null) {
    throw new Error(
      'the attempt has no recorded execution host; the supplier record cannot be verified',
    );
  }
  if (attempt.state !== 'authorized') {
    throw new Error(`the attempt is ${attempt.state}, not held`);
  }
  return { operation, attempt };
}

/**
 * Settles a held attempt as charged with the supplier's authenticated record (USG-31): its
 * exact cost, its generation id and its token counts.
 */
export async function resolveHeldAttempt(
  usage,
  db,
  { attempt, receipt, operatorId },
) {
  if (receipt.generationId !== attempt.effectId) {
    throw new Error('the supplier record does not match the attempt effect id');
  }
  const measurements = Object.fromEntries(
    [
      ['input_tokens', receipt.tokens.prompt],
      ['output_tokens', receipt.tokens.completion],
    ].filter(([, value]) => value !== undefined),
  );
  return inTransaction(usage, db, async (tx, fin) => {
    const result = await usage.resolveAttempt(tx, fin, {
      attemptId: attempt.attemptId,
      outcome: {
        kind: 'charged',
        costUsd: receipt.totalCostLexeme,
        effectId: receipt.generationId,
        measurements,
      },
      operatorId,
      reason:
        'held live OpenRouter generation settled from the authenticated supplier record',
    });
    if (result.status === 'denied')
      throw new Error(`Usage resolveAttempt: ${result.reason}`);
    return result;
  });
}

/** Whether the operator, at a terminal, typed `expected` back. */
export async function confirmTyped(question, expected) {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input, output });
  try {
    return (await rl.question(question)).trim() === expected;
  } finally {
    rl.close();
  }
}
