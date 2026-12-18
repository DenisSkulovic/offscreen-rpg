import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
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
} from '../../../src/legacy/commands/run-command.js';
import { prepareIntent } from '../../../src/legacy/commands/intent.js';
import {
  currentTerms,
  readUnverifiedQuoteTerms,
} from '../../../src/legacy/commands/consent.js';
import { admitOpeningInTransaction } from '../../../src/legacy/commands/continue-opening.js';
import {
  commandSelectionDigest,
  type CommandTuple,
} from '../../../src/legacy/commands/quotes.js';
import { isClearedForRetry } from '../../../src/legacy/commands/retry.js';
import {
  signQuote,
  type QuoteKeyRing,
} from '../../../src/legacy/commands/quote-token.js';
import { writerAdmissionPolicy } from '../../../src/legacy/writing/route-policy.js';
import { attemptView } from '../../fixtures/usage-rows.js';
import { selectAnswer, updatedValues } from '../../fixtures/scripted-world.js';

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
  const rowsOf = (
    table: string,
    fields: string[],
    qualified: string[],
  ): readonly object[] => {
    switch (table) {
      case 'usage_account':
        return [{ id: ID, enabled: world.payerEnabled ?? true, revision: 1n }];
      case 'story_play_command':
        return world.receipt ? [world.receipt] : [];
      case 'story':
        return [{ managedCollectionId: ID, currentConfigurationRevision: 1 }];
      case 'story_member': {
        const member = world.member ?? { canRead: true, canPlay: true };
        return [{ id: ID, userId: ACTOR.userId, canAdmin: true, ...member }];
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
        if (fields.includes('openingPolicy')) {
          const hold = world.hold ?? { policy: 'continue', block: null };
          return [{ openingPolicy: hold.policy, openingBlock: hold.block }];
        }
        if (qualified.includes('story_play_attempt.id')) {
          return [
            {
              'story_play_admission.id': ID,
              'story_play_attempt.id': OTHER,
            },
          ];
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
  const { db } = scriptedDatabase(({ text, values }) => {
    if (/^(begin|commit|rollback)/.test(text)) {
      return [];
    }
    if (text.startsWith('update')) {
      updates.push(updatedValues({ text, values }));
      return [];
    }
    if (text.includes('current_setting')) {
      return [{ level: 'read committed', previous: '0' }];
    }
    if (text.includes('clock_timestamp')) {
      return [{ live: world.live ?? true }];
    }
    const answered = selectAnswer(text, (table, fields, qualified) => {
      log.push(table);
      return rowsOf(table, fields, qualified);
    });
    if (answered !== undefined) {
      return answered;
    }
    return [];
  });
  return { db, log, updates };
}

const token = (command: CommandTuple) =>
  signQuote(KEYS, {
    v: 1,
    actorId: ACTOR.userId,
    commandKey: OPERATION,
    purpose: command.purpose,
    selectionDigest: commandSelectionDigest(STORY, command),
    ...currentTerms(POLICY, [
      command.purpose === 'opening-start' ? 'opening' : 'continuation',
    ]),
    expiresAt: '2030-01-01T00:00:00.000Z',
  });

const COMMANDS = {
  decision: {
    admit: admitDecision,
    command: {
      purpose: 'decision',
      tuple: { expectedPublicationId: ID, optionOrdinal: 0 },
    },
  },
  'opening-start': {
    admit: admitOpeningStart,
    command: { purpose: 'opening-start', tuple: { expectedFoundationId: ID } },
  },
  retry: {
    admit: admitRetry,
    command: { purpose: 'retry', tuple: { expectedAttemptId: ID } },
  },
} as const satisfies Record<string, { command: CommandTuple; admit: unknown }>;

const send = (kind: keyof typeof COMMANDS, world: World) => {
  const { admit, command } = COMMANDS[kind];
  const database = fake(world);
  const request = {
    storyId: STORY,
    operationId: OPERATION,
    quoteToken: token(command),
    ...command.tuple,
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
  const { command } = COMMANDS[kind];
  const quoteToken = token(command);
  const terms = readUnverifiedQuoteTerms(quoteToken);
  assert.ok(terms);
  const { intent, intentDigest } = await prepareIntent({
    envelope: {
      v: 1,
      kind,
      actor: ACTOR.userId,
      storyId: STORY,
      tuple: command.tuple,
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
