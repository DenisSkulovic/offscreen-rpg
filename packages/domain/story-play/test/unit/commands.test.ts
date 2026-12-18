import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTableName, type SQL, type Table } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  financeTransaction,
  type FinanceLock,
} from '@offscreen/usage/composition';
import type { Tx } from '@offscreen/db';
import {
  admitDecision,
  admitOpeningStart,
  admitRetry,
  type CommandDeps,
} from '../../src/commands/run-command.js';
import { prepareIntent } from '../../src/commands/intent.js';
import {
  currentTerms,
  readUnverifiedQuoteTerms,
} from '../../src/commands/consent.js';
import { admitOpeningInTransaction } from '../../src/commands/continue-opening.js';
import { commandSelectionDigest } from '../../src/commands/quotes.js';
import { isClearedForRetry } from '../../src/commands/retry.js';
import {
  signQuote,
  type QuoteKeyRing,
} from '../../src/commands/quote-token.js';
import { writerAdmissionPolicy } from '../../src/writing/route-policy.js';
import { attemptView } from '../fixtures/usage-rows.js';

const ACTOR = { userId: 'user-1' };
const STORY = '22222222-2222-4222-8222-222222222222';
const ID = '33333333-3333-4333-8333-333333333333';
const OTHER = '44444444-4444-4444-8444-444444444444';
const OPERATION = 'operation-1';

const KEYS: QuoteKeyRing = {
  current: { kid: 'k1', key: Buffer.alloc(32, 7) },
  previous: [],
};
const ROUTE = {
  transport: 'scripted' as const,
  routeId: 'route-a',
  routeVersion: 'v1',
  providerId: 'provider-a',
  modelId: 'model-a',
  issuer: 'synthetic-issuer',
  billingNamespace: 'synthetic-billing',
  endpoint: 'https://synthetic.invalid/v1',
  priceVersion: 'p1',
  unitPrices: {
    inputMicrousdPerMillionTokens: '100',
    outputMicrousdPerMillionTokens: '400',
  },
  maxPhysicalDispatches: 4,
  maxOutputTokensPerStep: 65536,
  capMicrousd: { initialization: '10', opening: '20', continuation: '30' },
};
const POLICY = writerAdmissionPolicy(ROUTE);
const DEPS: CommandDeps = {
  authority: {
    scripted: POLICY,
  },
  keys: KEYS,
};

interface World {
  receipt?: Record<string, unknown>;
  member?: { canRead: boolean; canPlay: boolean };
  payerEnabled?: boolean;
  head?: { id: string; sequence: number; kind: string };
  slotTaken?: boolean;
  hold?: { policy: string | null; block: string | null };
  /** The quote and the Begin deadline on the primary clock. */
  live?: boolean;
  attempt?: { status: string; usageOperationId: string | null };
}

const FOUNDATION = { id: ID, sequence: 1, kind: 'foundation' };
const PASSAGE = { id: ID, sequence: 2, kind: 'passage' };

/** Records reads and updates. It has no insert, so any new row fails the test. */
function fake(world: World = {}) {
  const log: string[] = [];
  const updates: unknown[] = [];
  const rowsOf = (table: string, fields: string[]): unknown[] => {
    switch (table) {
      case 'usage_account':
        return [{ id: ID, enabled: world.payerEnabled ?? true, revision: 1n }];
      case 'story_play_command':
        return world.receipt ? [world.receipt] : [];
      case 'story':
        return [{ managedCollectionId: ID, currentConfigurationRevision: 1 }];
      case 'story_member': {
        const member = world.member ?? { canRead: true, canPlay: true };
        return [{ id: ID, canAdmin: true, ...member }];
      }
      case 'story_publication':
        return world.head ? [{ offeredIntentions: ['a'], ...world.head }] : [];
      case 'story_play_admission':
        if (fields.includes('executionMode')) {
          return [{ executionMode: 'scripted' }];
        }
        if (fields.includes('intent')) {
          return [
            {
              intent: world.receipt?.intent ?? consentIntent(),
              purpose: 'initialization',
            },
          ];
        }
        if (fields.includes('policy')) {
          return [world.hold ?? { policy: 'continue', block: null }];
        }
        if (fields.includes('attemptId')) {
          return [{ admissionId: ID, attemptId: OTHER }];
        }
        return world.slotTaken ? [{ id: ID }] : [];
      case 'story_play_attempt':
        if (!world.attempt) {
          return [];
        }
        return fields.includes('purpose')
          ? [{ admissionId: ID, purpose: 'continuation', ...world.attempt }]
          : [{ id: ID, ordinal: 1, ...world.attempt }];
      // No limit is configured, so funding refuses at its first step.
      case 'usage_limit':
        return [];
      default:
        return assert.fail(`unexpected read of ${table}`);
    }
  };
  const tx = {
    select: (selected?: object) => ({
      from: (table: Table) => {
        const name = getTableName(table);
        log.push(name);
        const chain: Promise<unknown[]> = Object.assign(
          Promise.resolve().then(() =>
            rowsOf(name, Object.keys(selected ?? {})),
          ),
          {
            where: () => chain,
            for: () => chain,
            limit: () => chain,
            orderBy: () => chain,
            innerJoin: () => chain,
          },
        );
        return chain;
      },
    }),
    update: () => ({
      set: (values: unknown) => ({
        where: () => {
          updates.push(values);
          return Promise.resolve();
        },
      }),
    }),
    execute: (statement: SQL) => {
      const { sql } = new PgDialect().sqlToQuery(statement);
      if (sql.includes('current_setting')) {
        return Promise.resolve({
          rows: [{ level: 'read committed', previous: '0' }],
        });
      }
      if (sql.includes('clock_timestamp')) {
        return Promise.resolve({ rows: [{ live: world.live ?? true }] });
      }
      return Promise.resolve({ rows: [] });
    },
  };
  const db = {
    transaction: (run: (handle: unknown) => Promise<unknown>) =>
      Promise.resolve(run(tx)),
  } as unknown as Parameters<typeof admitDecision>[0];
  return { db, log, updates };
}

const token = (
  purpose: 'decision' | 'opening-start' | 'retry',
  tuple: Record<string, unknown>,
) =>
  signQuote(KEYS, {
    v: 1,
    actorId: ACTOR.userId,
    commandKey: OPERATION,
    purpose,
    selectionDigest: commandSelectionDigest(STORY, {
      purpose,
      tuple,
    } as never),
    ...currentTerms(POLICY, [
      purpose === 'opening-start' ? 'opening' : 'continuation',
    ]),
    expiresAt: '2030-01-01T00:00:00.000Z',
  });

const COMMANDS = {
  decision: {
    admit: admitDecision,
    tuple: { expectedPublicationId: ID, optionOrdinal: 0 },
  },
  'opening-start': {
    admit: admitOpeningStart,
    tuple: { expectedFoundationId: ID },
  },
  retry: { admit: admitRetry, tuple: { expectedAttemptId: ID } },
} as const;

const send = (kind: keyof typeof COMMANDS, world: World) => {
  const { admit, tuple } = COMMANDS[kind];
  const database = fake(world);
  const request = {
    storyId: STORY,
    operationId: OPERATION,
    quoteToken: token(kind, tuple),
    ...tuple,
  };
  return {
    ...database,
    request,
    result: admit(database.db, DEPS, ACTOR, request),
  };
};

const failed = { status: 'failed_known', usageOperationId: null };

test('each command keeps its refusal codes and calls no Usage operation', async () => {
  const cases: [keyof typeof COMMANDS, World, string][] = [
    ['decision', { head: { ...PASSAGE, id: OTHER } }, 'stale_head'],
    ['decision', { head: FOUNDATION }, 'wrong_head'],
    ['decision', { head: PASSAGE, slotTaken: true }, 'slot_taken'],
    [
      'decision',
      { member: { canRead: false, canPlay: true } },
      'not_available',
    ],
    [
      'decision',
      { member: { canRead: true, canPlay: false } },
      'not_available',
    ],
    ['decision', { live: false }, 'quote_expired'],
    ['decision', { payerEnabled: false }, 'payer_disabled'],
    ['decision', { head: PASSAGE }, 'limit_missing'],
    ['opening-start', { head: PASSAGE }, 'wrong_head'],
    ['opening-start', { head: FOUNDATION }, 'opening_not_held'],
    [
      'opening-start',
      {
        head: { ...FOUNDATION, id: OTHER },
        hold: { policy: 'hold', block: null },
      },
      'stale_head',
    ],
    // A different key lost the one opening slot.
    [
      'opening-start',
      {
        head: FOUNDATION,
        hold: { policy: 'hold', block: null },
        slotTaken: true,
      },
      'slot_taken',
    ],
    ['retry', {}, 'retry_not_eligible'],
    [
      'retry',
      { attempt: { status: 'held', usageOperationId: ID } },
      'retry_not_eligible',
    ],
    ['retry', { attempt: failed }, 'retry_not_eligible'],
    // The quote is checked before opening eligibility and before the payer.
    [
      'opening-start',
      { head: PASSAGE, live: false, payerEnabled: false },
      'quote_expired',
    ],
    // A missing retry target is refused before the quote.
    ['retry', { live: false }, 'retry_not_eligible'],
  ];
  for (const [kind, world, code] of cases) {
    const sent = send(kind, world);
    assert.deepEqual(
      await sent.result,
      { status: 'refused', code },
      `${kind} ${code}`,
    );
    // Only the funding case reaches Usage's limits, and it stops at the missing one.
    assert.equal(
      sent.log.includes('usage_limit'),
      code === 'limit_missing',
      `${kind} ${code}`,
    );
  }
});

async function receiptOf(kind: keyof typeof COMMANDS) {
  const { tuple } = COMMANDS[kind];
  const quoteToken = token(kind, tuple);
  const terms = readUnverifiedQuoteTerms(quoteToken);
  assert.ok(terms);
  const { intent, intentDigest } = await prepareIntent({
    envelope: {
      v: 1,
      kind,
      actor: ACTOR.userId,
      storyId: STORY,
      tuple,
      quoteTokenDigest: terms.quoteTokenDigest,
      consent: terms.consent,
    },
    texts: {},
  });
  return { intent, intentDigest, admissionId: ID, attemptId: OTHER };
}

test('a replay precedes quote expiry, payer state, eligibility and the retry target', async () => {
  // No head (eligibility unavailable) and no attempt (retry target unavailable).
  for (const kind of ['decision', 'opening-start', 'retry'] as const) {
    const world = {
      receipt: await receiptOf(kind),
      live: false,
      payerEnabled: false,
    };
    const sent = send(kind, world);
    assert.deepEqual(
      await sent.result,
      { status: 'replayed', storyId: STORY, admissionId: ID, attemptId: OTHER },
      kind,
    );
    assert.ok(!sent.log.includes('usage_limit'), kind);
    assert.ok(!sent.log.includes('story_play_attempt'), kind);
  }
  const world = { receipt: await receiptOf('decision') };
  assert.deepEqual(
    await admitDecision(fake(world).db, DEPS, ACTOR, {
      ...send('decision', world).request,
      optionOrdinal: 1,
    }),
    { status: 'refused', code: 'operation_conflict' },
  );
});

test('only a closed operation with every call settled or released and no open flag clears a retry', () => {
  const cleared = {
    closedAt: '2026-01-01T00:00:00.000Z',
    attempts: [attemptView('settled'), attemptView('released')],
  };
  assert.ok(isClearedForRetry(cleared));
  for (const over of [
    { closedAt: null },
    { attempts: [attemptView('reserved')] },
    { attempts: [attemptView('authorized')] },
    { attempts: [attemptView('settled', ['unknown_outcome'])] },
    { attempts: [attemptView('settled', ['amount_conflict'])] },
  ]) {
    assert.ok(!isClearedForRetry({ ...cleared, ...over }));
  }
});

const consentIntent = (policy = POLICY) =>
  JSON.stringify({
    consent: currentTerms(policy, ['initialization', 'opening']),
    selection: { executionMode: 'scripted' },
  });

async function advance(
  world: World,
  { policy = POLICY, intent = consentIntent() } = {},
) {
  const database = fake({
    head: FOUNDATION,
    receipt: {
      actorUserId: ACTOR.userId,
      storyId: STORY,
      intent,
      attemptId: ID,
    },
    ...world,
  });
  const run = await financeTransaction(
    database.db,
    (tx: Tx, fin: FinanceLock) =>
      admitOpeningInTransaction(
        tx,
        fin,
        {
          authority: {
            scripted: policy,
          },
        },
        { initializationAdmissionId: ID },
      ),
  );
  assert.ok(run.status === 'committed', run.status);
  return { ...database, value: run.value };
}

test('each failed consent condition blocks the opening as consent_expired', async () => {
  const cases: [string, World, Parameters<typeof advance>[1]][] = [
    [
      'changed price',
      {},
      { policy: writerAdmissionPolicy({ ...ROUTE, priceVersion: 'p2' }) },
    ],
    [
      'raised opening cap',
      {},
      {
        policy: writerAdmissionPolicy({
          ...ROUTE,
          capMicrousd: { ...ROUTE.capMicrousd, opening: '21' },
        }),
      },
    ],
    ['revoked participant', { member: { canRead: true, canPlay: false } }, {}],
    ['passed deadline', { live: false }, {}],
  ];
  for (const [name, world, options] of cases) {
    const { value, updates, log } = await advance(world, options);
    assert.deepEqual(
      value,
      { status: 'blocked', storyId: STORY, block: 'consent_expired' },
      name,
    );
    assert.deepEqual(updates, [{ openingBlock: 'consent_expired' }], name);
    assert.ok(!log.includes('usage_limit'), name);
  }
});

test('a funding refusal blocks the opening as funding_unavailable', async () => {
  for (const world of [{ payerEnabled: false }, {}]) {
    const { value, updates } = await advance(world);
    assert.deepEqual(value, {
      status: 'blocked',
      storyId: STORY,
      block: 'funding_unavailable',
    });
    assert.deepEqual(updates, [{ openingBlock: 'funding_unavailable' }]);
  }
});

test('a taken slot, a block or a hold writes nothing and reaches no Usage read', async () => {
  const cases: [World, unknown][] = [
    [
      { slotTaken: true },
      { status: 'exists', storyId: STORY, admissionId: ID, attemptId: OTHER },
    ],
    [
      { hold: { policy: 'continue', block: 'funding_unavailable' } },
      { status: 'blocked', storyId: STORY, block: 'funding_unavailable' },
    ],
    [
      { hold: { policy: 'hold', block: null } },
      { status: 'not_due', reason: 'held' },
    ],
    [{ head: PASSAGE }, { status: 'not_due', reason: 'wrong_head' }],
  ];
  for (const [world, expected] of cases) {
    const { value, updates, log } = await advance(world);
    assert.deepEqual(value, expected);
    assert.deepEqual(updates, []);
    assert.ok(!log.includes('usage_limit'));
  }
});
