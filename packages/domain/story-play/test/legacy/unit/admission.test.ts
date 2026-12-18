import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { headRow } from '../../fixtures/rows.js';
import { insertedRow } from '../../fixtures/scripted-world.js';
import { bell } from '../../fixtures/starter.js';
import {
  continuationAfter,
  openingAfter,
  persistAdmission,
  type NewAdmission,
} from '../../../src/legacy/commands/records.js';
import {
  admitDecision,
  admitOpeningStart,
  admitRetry,
  type CommandDeps,
} from '../../../src/legacy/commands/run-command.js';
import {
  checkDecision,
  checkOpeningStart,
} from '../../../src/legacy/commands/eligibility.js';
import {
  launchStory,
  type LaunchDeps,
} from '../../../src/legacy/commands/launch.js';
import { createFence } from '../../../src/legacy/writing/attempts/fence.js';

/** The values `persistAdmission` inserts for one admission, without its generated id. */
async function inserted(admission: NewAdmission) {
  const { db, statements } = scriptedDatabase(() => []);
  const root =
    admission.purpose === 'initialization' ||
    admission.purpose === 'prepared-opening';
  const id = await db.transaction((tx) =>
    persistAdmission(tx, {
      storyId: 's',
      admission,
      memberId: 'm',
      configurationRevision: 1,
      intent: 'i',
      ...(root ? { executionMode: 'scripted' as const } : {}),
    }),
  );
  const { id: insertedId, ...row } = headRow(
    statements.filter((s) => s.text.startsWith('insert')).map(insertedRow),
    'expected the admission insert',
  );
  assert.equal(insertedId, id);
  return row;
}

const common = {
  storyId: 's',
  openingBlock: null,
  memberId: 'm',
  configurationRevision: 1,
  compositionDigest: null,
  executionMode: null,
  intent: 'i',
};
const absent = {
  baseSequence: 0,
  baseKind: null,
  openingPolicy: null,
  chosenOptionOrdinal: null,
};

const foundationHead = {
  id: 'f',
  sequence: 1,
  kind: 'foundation',
  offeredIntentions: null,
};
const passageHead = {
  id: 'p',
  sequence: 2,
  kind: 'passage',
  offeredIntentions: [],
};

test('each admission purpose is stored with only the columns that purpose has', async () => {
  const cases: [NewAdmission, Record<string, unknown>][] = [
    [
      { purpose: 'initialization', openingPolicy: 'hold' },
      {
        ...absent,
        purpose: 'initialization',
        openingPolicy: 'hold',
        executionMode: 'scripted',
      },
    ],
    [
      { purpose: 'prepared-opening' },
      { ...absent, purpose: 'prepared-opening', executionMode: 'scripted' },
    ],
    [
      openingAfter(foundationHead),
      {
        ...absent,
        purpose: 'opening',
        baseSequence: 1,
        baseKind: 'foundation',
      },
    ],
    [
      continuationAfter(passageHead, 0),
      {
        ...absent,
        purpose: 'continuation',
        baseSequence: 2,
        baseKind: 'passage',
        chosenOptionOrdinal: 0,
      },
    ],
  ];
  for (const [admission, columns] of cases) {
    assert.deepEqual(await inserted(admission), { ...common, ...columns });
  }
});

test('an opening or continuation needs a published head of the matching kind and a valid option', () => {
  assert.throws(() => openingAfter(passageHead), /expected a foundation head/);
  assert.throws(
    () => openingAfter({ ...foundationHead, sequence: 0 }),
    /expected a foundation head/,
  );
  assert.throws(
    () => continuationAfter(foundationHead, 0),
    /expected a passage head/,
  );
  assert.throws(
    () => continuationAfter(passageHead, -1),
    /invalid option ordinal/,
  );
});

// No database: every command below is refused before a transaction is opened.
const noDb = scriptedDatabase(() => []).db;
const actor = { userId: 'u1' };
const STORY = '00000000-0000-4000-8000-000000000001';
const KEYS = {
  current: { kid: 'k1', key: Buffer.alloc(32, 7) },
  previous: [],
};
const OTHER = '00000000-0000-4000-8000-000000000002';

test('a malformed opening-start, decision or retry is refused before any statement', async () => {
  const deps: CommandDeps = { authority: {}, keys: KEYS };
  const invalid = { status: 'refused', code: 'invalid_input' };
  const command = { storyId: STORY, operationId: 'k', quoteToken: 't' };
  for (const [admit, request] of [
    [admitOpeningStart, {}],
    [admitDecision, {}],
    [
      admitDecision,
      { ...command, expectedPublicationId: OTHER, optionOrdinal: -1 },
    ],
    [
      admitRetry,
      { ...command, storyId: 'not-a-uuid', expectedAttemptId: 'not-a-uuid' },
    ],
  ] as const) {
    assert.deepEqual(await admit(noDb, deps, actor, request), invalid);
  }
});

test('opening-start: foundation head, hold or block, free slot', () => {
  const foundation = {
    id: 'f',
    sequence: 1,
    kind: 'foundation',
    offeredIntentions: null,
  };
  const ok = {
    head: foundation,
    slotTaken: false,
    policy: 'hold',
    block: null,
  };
  assert.equal(checkOpeningStart(ok), undefined);
  assert.equal(
    checkOpeningStart({
      ...ok,
      policy: 'continue',
      block: 'funding_unavailable',
    }),
    undefined,
  );
  assert.deepEqual(checkOpeningStart({ ...ok, policy: 'continue' }), {
    kind: 'refused',
    reason: 'opening-not-held',
  });
  assert.deepEqual(checkOpeningStart({ ...ok, slotTaken: true }), {
    kind: 'refused',
    reason: 'slot-taken',
  });
  assert.deepEqual(checkOpeningStart({ ...ok, head: undefined }), {
    kind: 'refused',
    reason: 'wrong-head',
  });
  assert.deepEqual(
    checkOpeningStart({
      ...ok,
      head: { id: 'p', sequence: 2, kind: 'passage', offeredIntentions: [] },
    }),
    { kind: 'refused', reason: 'wrong-head' },
  );
});

test('decision: playable head, offered option, free slot', () => {
  const head = {
    id: 'p2',
    sequence: 3,
    kind: 'passage',
    offeredIntentions: [
      { label: 'a', intent: 'a' },
      { label: 'b', intent: 'b' },
    ],
  };
  const ok = {
    head,
    expectedPublicationId: 'p2',
    optionOrdinal: 1,
    slotTaken: false,
  };
  assert.equal(checkDecision(ok), undefined);
  assert.deepEqual(checkDecision({ ...ok, expectedPublicationId: 'p1' }), {
    kind: 'refused',
    reason: 'stale-head',
  });
  assert.deepEqual(checkDecision({ ...ok, head: undefined }), {
    kind: 'refused',
    reason: 'stale-head',
  });
  assert.deepEqual(checkDecision({ ...ok, optionOrdinal: 2 }), {
    kind: 'refused',
    reason: 'option-not-offered',
  });
  assert.deepEqual(
    checkDecision({ ...ok, head: { ...head, offeredIntentions: null } }),
    { kind: 'refused', reason: 'option-not-offered' },
  );
  assert.deepEqual(checkDecision({ ...ok, slotTaken: true }), {
    kind: 'refused',
    reason: 'slot-taken',
  });
  assert.deepEqual(
    checkDecision({
      ...ok,
      head: { ...head, kind: 'foundation', offeredIntentions: null },
    }),
    { kind: 'refused', reason: 'wrong-head' },
  );
});

const everywhere = {
  characters: 'broad',
  places: 'broad',
  groups: 'broad',
  worldElements: 'broad',
  history: 'broad',
} as const;

test('a malformed launch is refused before any statement', async () => {
  const selection = {
    kind: 'custom',
    premise: 'A premise.',
    profilePin: { profileId: STORY, revisionId: OTHER },
    references: [],
    creativeSettings: {
      overrides: {},
      invention: everywhere,
      inventionPreset: 'open-world',
      inventionCeiling: everywhere,
    },
    inspect: false,
  };
  const prepared = {
    kind: 'prepared',
    experiencePin: { key: 'bell', version: 1, digest: 'a'.repeat(64) },
    supportedCustomization: {
      profilePin: selection.profilePin,
      references: [],
      creativeSettings: {
        overrides: {},
        invention: everywhere,
        inventionPreset: 'open-world',
      },
    },
    inspect: false,
  };
  const base = { launchId: STORY, selection, quoteToken: 't' };
  const deps: LaunchDeps = {
    authority: {},
    storyRuntime: {
      deployment: 'development-poc',
      scriptedRuntimeConfigured: true,
    },
    keys: KEYS,
    release: (await bell()).release,
  };
  const launch = (request: unknown) => launchStory(noDb, deps, actor, request);
  // Control: both selections are well formed, so only the token is refused.
  for (const request of [base, { ...base, selection: prepared }]) {
    assert.deepEqual(await launch(request), {
      status: 'refused',
      code: 'quote_invalid',
    });
  }
  for (const request of [
    { ...base, selection: prepared, openingPolicy: 'hold' },
    { ...base, texts: { direction: 'x' } },
    { ...base, selection: { ...selection, premise: '\ud800' } },
    { ...base, launchId: '' },
  ]) {
    assert.deepEqual(await launch(request), {
      status: 'refused',
      code: 'invalid_selection',
    });
  }
});

test('a fence needs an executor reference', () => {
  assert.throws(
    () =>
      createFence({
        storyId: 's',
        userId: 'u',
        attemptId: 'a',
        executorRef: '',
      }),
    RangeError,
  );
  assert.equal(
    typeof createFence({
      storyId: 's',
      userId: 'u',
      attemptId: 'a',
      executorRef: 'x',
    }),
    'function',
  );
});
