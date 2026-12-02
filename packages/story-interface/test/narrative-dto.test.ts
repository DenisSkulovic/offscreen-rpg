import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseNarrativeCommand,
  parseNarrativeDomainRefusal,
  parseNarrativeSuccess,
  projectNarrativeDomainRefusal,
  projectNarrativeSuccess,
  type NarrativeDomainCode,
} from '../src/narrative-dto';
import {
  parseCollection,
  parseHistory,
  parseReceipt,
  type CommandV1,
} from '../src/narrative-campaign/index';
import {
  parseNarrativeTarget,
  type NarrativeRoute,
} from '../src/narrative-routes';
import { decodeCompactNarrativeJson } from '../src/narrative-wire';

// Distinct canonical lowercase UUIDv4 literals with hex letters.
const CAMPAIGN = 'abcdef01-2345-4678-89ab-cdef01234567';
const OTHER_CAMPAIGN = 'bcdef012-3456-4789-9abc-def012345678';
const KEY = 'fedcba98-7654-4321-a0b1-c2d3e4f50617';
const OTHER_KEY = 'edcba987-6543-4210-b1c2-d3e4f5061728';
const OFFER = 'cdef0123-4567-4890-8bcd-ef0123456789';
const CHOICE = 'def01234-5678-4901-9cde-f01234567890';
const hex8 = (n: number) => n.toString(16).padStart(8, '0');
const sceneId = (n: number) => `${hex8(n)}-5555-4555-8555-555555555555`;
const itemKey = (n: number) => `${hex8(n)}-6666-4666-8666-666666666666`;
const P = '/api/application/v1';
const T0 = '2026-03-04T05:06:07.800Z';

function route(method: 'GET' | 'PUT', target: string): NarrativeRoute {
  const descriptor = parseNarrativeTarget(method, target);
  assert.ok(descriptor, target);
  return descriptor.route;
}
const opening = route('PUT', `${P}/campaign-launches/${KEY}`);
const decision = route('PUT', `${P}/campaigns/${CAMPAIGN}/decisions/${KEY}`);
const operation = route('GET', `${P}/campaign-operations/${KEY}`);
const current = route('GET', `${P}/campaigns/${CAMPAIGN}`);
const scene4 = route('GET', `${P}/campaigns/${CAMPAIGN}/scenes/4`);
const history = (query = '') =>
  route('GET', `${P}/campaigns/${CAMPAIGN}/history${query}`);
const collection = (query = '') => route('GET', `${P}/campaigns${query}`);

const openingCommand: CommandV1 = {
  kind: 'opening.v1',
  clientOperationId: KEY,
  source: { kind: 'prompt', prompt: 'A lantern flickers in the harbor fog.' },
};
const decisionCommand: CommandV1 = {
  kind: 'decision.v1',
  clientOperationId: KEY,
  campaignId: CAMPAIGN,
  expectedSequence: 3,
  sceneId: sceneId(3),
  offerId: OFFER,
  choiceId: CHOICE,
};

type Receipt = Record<string, unknown>;
function receipt(
  state: string,
  extra: {
    kind?: string;
    key?: string;
    campaign?: string;
    reason?: string | null;
    sequence?: number;
  } = {},
): Receipt {
  const published = state === 'published';
  return {
    clientOperationId: extra.key ?? KEY,
    kind: extra.kind ?? 'opening',
    campaignId: extra.campaign ?? CAMPAIGN,
    version: 2,
    state,
    reason: extra.reason ?? null,
    result: published
      ? { sceneId: sceneId(extra.sequence ?? 1), sequence: extra.sequence ?? 1 }
      : null,
  };
}

function meta(sequence: number) {
  return {
    sceneId: sceneId(sequence),
    sequence,
    parentSceneId: sequence === 1 ? null : sceneId(sequence - 1),
    title: `Scene ${sequence}`,
  };
}
function fullScene(sequence: number) {
  return {
    ...meta(sequence),
    paragraphs: ['The tide turns.'],
    offer: {
      offerId: OFFER,
      prompt: 'What now?',
      choices: [{ choiceId: CHOICE, label: 'Wait', description: null }],
    },
  };
}

test('PUT commands bind exact key, kind and campaign to the admitted path', () => {
  assert.deepEqual(
    parseNarrativeCommand(opening, openingCommand),
    openingCommand,
  );
  assert.deepEqual(
    parseNarrativeCommand(decision, decisionCommand),
    decisionCommand,
  );
  const parsed = parseNarrativeCommand(opening, openingCommand);
  assert.notEqual(parsed, openingCommand); // detached copy

  const crossed: Array<[NarrativeRoute, unknown]> = [
    [opening, { ...openingCommand, clientOperationId: OTHER_KEY }],
    [decision, { ...decisionCommand, clientOperationId: OTHER_KEY }],
    [decision, { ...decisionCommand, campaignId: OTHER_CAMPAIGN }],
    [opening, decisionCommand], // swapped kind
    [decision, openingCommand], // swapped kind
    [opening, { ...openingCommand, ownerId: KEY }], // extra owner
    [opening, { ...openingCommand, hash: 'a'.repeat(64) }], // extra hash
    [decision, { ...decisionCommand, owner: CAMPAIGN }],
    [current, openingCommand], // GET route never takes a body
    [operation, decisionCommand],
    [opening, { kind: 'opening.v1', clientOperationId: KEY }], // missing source
    [
      opening,
      {
        ...openingCommand,
        source: { kind: 'prompt', prompt: 'bad \ud800 scalar' },
      },
    ],
    [
      opening,
      {
        ...openingCommand,
        source: { kind: 'prompt', prompt: 'x'.repeat(24001) },
      },
    ],
    [decision, { ...decisionCommand, expectedSequence: 0 }],
    [opening, null],
    [opening, 'opening'],
  ];
  for (const [candidate, value] of crossed) {
    assert.equal(
      parseNarrativeCommand(candidate, value),
      null,
      JSON.stringify(value),
    );
  }
});

test('a full 24,000 code-unit multibyte prompt survives unnormalized through 01 and 04', () => {
  const prompt = `"\\\n${'é世😀'.repeat(5999)}x`;
  assert.equal(prompt.length, 24000);
  const command = { ...openingCommand, source: { kind: 'prompt', prompt } };
  const bytes = new TextEncoder().encode(JSON.stringify(command));
  const frame = decodeCompactNarrativeJson(bytes, 196608);
  assert.ok(frame.ok);
  const parsed = parseNarrativeCommand(opening, frame.value);
  assert.deepEqual(parsed, command);
  assert.equal(
    parsed?.kind === 'opening.v1' && parsed.source.kind === 'prompt'
      ? parsed.source.prompt
      : null,
    prompt,
  );
});

test('PUT receipt status is derived from state and the exact status is required', () => {
  const inProgress = ['admitted', 'running'] as const;
  for (const state of ['preparing', ...inProgress]) {
    const value = receipt(state);
    const projected = projectNarrativeSuccess(opening, value, openingCommand);
    assert.equal(projected?.status, 202, state);
    assert.deepEqual(
      parseNarrativeSuccess(opening, 202, value, openingCommand)?.dto,
      value,
    );
    assert.equal(
      parseNarrativeSuccess(opening, 200, value, openingCommand),
      null,
      state,
    );
  }
  for (const state of inProgress) {
    const value = receipt(state, { kind: 'decision' });
    assert.equal(
      parseNarrativeSuccess(decision, 202, value, decisionCommand)?.status,
      202,
    );
    assert.equal(
      parseNarrativeSuccess(decision, 200, value, decisionCommand),
      null,
    );
  }
  const terminal: Array<[string, Receipt]> = [
    ['held', receipt('held', { reason: 'capacity' })],
    ['uncertain', receipt('uncertain', { reason: 'effect-unsettled' })],
    ['rejected', receipt('rejected', { reason: 'execution-rejected' })],
    ['published', receipt('published', { sequence: 1 })],
  ];
  for (const [name, value] of terminal) {
    assert.equal(
      parseNarrativeSuccess(opening, 200, value, openingCommand)?.status,
      200,
      name,
    );
    assert.equal(
      parseNarrativeSuccess(opening, 202, value, openingCommand),
      null,
      name,
    );
  }
  const published = receipt('published', { kind: 'decision', sequence: 4 });
  assert.equal(
    parseNarrativeSuccess(decision, 200, published, decisionCommand)?.status,
    200,
  );
  for (const status of [201, 204, 400, 404, 409, 503, 0]) {
    assert.equal(
      parseNarrativeSuccess(
        opening,
        status,
        receipt('held', { reason: 'capacity' }),
        openingCommand,
      ),
      null,
    );
  }
  // The result is a detached D04 copy, never the caller's object.
  const input = receipt('running');
  const out = parseNarrativeSuccess(opening, 202, input, openingCommand);
  assert.notEqual(out?.dto, input);
});

test('crossed or inconsistent PUT receipts are null, never a fake held or uncertain', () => {
  const cases: Array<[string, NarrativeRoute, Receipt, CommandV1 | null]> = [
    [
      'crossed key',
      opening,
      receipt('running', { key: OTHER_KEY }),
      openingCommand,
    ],
    [
      'crossed kind',
      opening,
      receipt('running', { kind: 'decision' }),
      openingCommand,
    ],
    ['decision kind on opening', decision, receipt('running'), decisionCommand],
    [
      'crossed campaign',
      decision,
      receipt('running', { kind: 'decision', campaign: OTHER_CAMPAIGN }),
      decisionCommand,
    ],
    [
      'opening wrong sequence',
      opening,
      receipt('published', { sequence: 2 }),
      openingCommand,
    ],
    [
      'decision sequence base',
      decision,
      receipt('published', { kind: 'decision', sequence: 3 }),
      decisionCommand,
    ],
    [
      'decision sequence base+2',
      decision,
      receipt('published', { kind: 'decision', sequence: 5 }),
      decisionCommand,
    ],
    ['missing original command', opening, receipt('running'), null],
    [
      'crossed original command key',
      opening,
      receipt('running'),
      { ...openingCommand, clientOperationId: OTHER_KEY },
    ],
    [
      'crossed original command kind',
      opening,
      receipt('running'),
      decisionCommand,
    ],
    [
      'crossed original command campaign',
      decision,
      receipt('running', { kind: 'decision' }),
      { ...decisionCommand, campaignId: OTHER_CAMPAIGN },
    ],
    [
      'preparing decision is not a D04 receipt',
      decision,
      receipt('preparing', { kind: 'decision' }),
      decisionCommand,
    ],
  ];
  for (const [name, candidate, value, command] of cases) {
    for (const status of [200, 202]) {
      assert.equal(
        parseNarrativeSuccess(candidate, status, value, command),
        null,
        name,
      );
    }
    assert.equal(
      projectNarrativeSuccess(candidate, value, command),
      null,
      name,
    );
  }
});

test('GET operation accepts every legal receipt state for the exact key at 200 only', () => {
  const values = [
    receipt('preparing'),
    receipt('admitted', { kind: 'decision' }),
    receipt('running'),
    receipt('held', { reason: 'deadline' }),
    receipt('uncertain', { reason: 'custody-conflict' }),
    receipt('rejected', { reason: 'authority-denied' }),
    receipt('published', { kind: 'decision', sequence: 7 }),
  ];
  for (const value of values) {
    assert.deepEqual(parseNarrativeSuccess(operation, 200, value)?.dto, value);
    assert.equal(parseNarrativeSuccess(operation, 202, value), null);
    assert.equal(
      parseNarrativeSuccess(operation, 200, value, openingCommand),
      null,
    );
  }
  assert.equal(
    parseNarrativeSuccess(
      operation,
      200,
      receipt('running', { key: OTHER_KEY }),
    ),
    null,
  );
  assert.equal(
    parseNarrativeSuccess(operation, 200, {
      ...receipt('running'),
      owner: KEY,
    }),
    null,
  );
});

test('current: playable and associated pending opening bind the exact campaign', () => {
  const playable = {
    campaignId: CAMPAIGN,
    viewVersion: 3,
    activeOperation: null,
    state: 'playable',
    scene: fullScene(2),
    canChoose: true,
  };
  const pending = {
    campaignId: CAMPAIGN,
    viewVersion: 1,
    activeOperation: receipt('running'),
    state: 'opening',
    scene: null,
    canChoose: false,
  };
  for (const value of [playable, pending]) {
    assert.deepEqual(parseNarrativeSuccess(current, 200, value)?.dto, value);
    assert.equal(parseNarrativeSuccess(current, 202, value), null);
    assert.equal(
      parseNarrativeSuccess(current, 200, {
        ...value,
        campaignId: OTHER_CAMPAIGN,
      }),
      null,
    );
    assert.equal(
      parseNarrativeSuccess(current, 200, { ...value, localKey: 'private' }),
      null,
    );
  }
  const leaked = {
    ...playable,
    scene: {
      ...fullScene(2),
      offer: {
        ...fullScene(2).offer,
        choices: [
          {
            choiceId: CHOICE,
            label: 'Wait',
            description: null,
            intent: 'secret',
          },
        ],
      },
    },
  };
  assert.equal(parseNarrativeSuccess(current, 200, leaked), null);
});

test('historical scene binds campaign and exact requested sequence and is never choosable', () => {
  const value = { campaignId: CAMPAIGN, scene: fullScene(4), canChoose: false };
  assert.deepEqual(parseNarrativeSuccess(scene4, 200, value)?.dto, value);
  assert.equal(
    parseNarrativeSuccess(scene4, 200, {
      ...value,
      campaignId: OTHER_CAMPAIGN,
    }),
    null,
  );
  assert.equal(
    parseNarrativeSuccess(scene4, 200, { ...value, scene: fullScene(5) }),
    null,
  );
  assert.equal(
    parseNarrativeSuccess(scene4, 200, { ...value, canChoose: true }),
    null,
  );
  assert.equal(parseNarrativeSuccess(scene4, 202, value), null);
});

function historyPage(
  top: number,
  count: number,
  next: number | null,
  campaign = CAMPAIGN,
) {
  return {
    campaignId: campaign,
    items: Array.from({ length: count }, (_, i) => meta(top - i)),
    nextBefore: next,
  };
}

test('history correlation: default 20, explicit limit, before, final pages', () => {
  const full20 = historyPage(100, 20, 81);
  assert.ok(parseHistory(full20));
  assert.ok(parseNarrativeSuccess(history(), 200, full20));
  const page21 = historyPage(100, 21, 80);
  assert.ok(parseHistory(page21)); // D04-valid; the route default 20 refuses it
  assert.equal(parseNarrativeSuccess(history(), 200, page21), null);

  const limit3 = history('?limit=3');
  assert.ok(parseNarrativeSuccess(limit3, 200, historyPage(10, 3, 8)));
  assert.equal(parseNarrativeSuccess(limit3, 200, historyPage(10, 4, 7)), null);

  assert.ok(
    parseNarrativeSuccess(history('?before=1'), 200, historyPage(0, 0, null)),
  );
  assert.ok(
    parseNarrativeSuccess(history('?limit=5'), 200, historyPage(3, 3, null)),
  );

  const shortWithNext = historyPage(5, 2, 4);
  assert.ok(parseHistory(shortWithNext));
  assert.equal(
    parseNarrativeSuccess(history('?limit=3'), 200, shortWithNext),
    null,
  );

  assert.equal(
    parseNarrativeSuccess(
      history(),
      200,
      historyPage(5, 3, null, OTHER_CAMPAIGN),
    ),
    null,
  );
  assert.ok(
    parseNarrativeSuccess(
      history('?limit=3&before=6'),
      200,
      historyPage(5, 3, 3),
    ),
  );
  assert.ok(parseHistory(historyPage(5, 3, 3)));
  assert.equal(
    parseNarrativeSuccess(
      history('?limit=3&before=5'),
      200,
      historyPage(5, 3, 3),
    ),
    null,
  );
  assert.equal(
    parseNarrativeSuccess(
      history('?limit=3&before=3'),
      200,
      historyPage(5, 3, 3),
    ),
    null,
  );

  const mismatched = historyPage(10, 3, 9);
  assert.equal(parseHistory(mismatched), null);
  assert.equal(
    parseNarrativeSuccess(history('?limit=3'), 200, mismatched),
    null,
  );
  const brokenChain = {
    ...historyPage(10, 3, 8),
    items: [meta(10), meta(8), meta(7)],
  };
  assert.equal(
    parseNarrativeSuccess(history('?limit=3'), 200, brokenChain),
    null,
  );
  assert.equal(
    parseNarrativeSuccess(history(), 202, historyPage(3, 3, null)),
    null,
  );
});

function item(createdAt: string, key: string, campaign = CAMPAIGN) {
  return {
    createdAt,
    openingReceipt: receipt('preparing', { key, campaign }),
    campaign: null,
  };
}
const TIES = [itemKey(0xe), itemKey(0xd), itemKey(0xc)];

test('collection correlation: limits, cursors, ties and duplicate opening keys', () => {
  const empty = { items: [], next: null };
  assert.ok(parseNarrativeSuccess(collection(), 200, empty));
  assert.ok(parseNarrativeSuccess(collection('?limit=1'), 200, empty));

  const full2 = {
    items: [item(T0, TIES[0] as string), item(T0, TIES[1] as string)],
    next: { createdAt: T0, clientOperationId: TIES[1] as string },
  };
  assert.ok(parseCollection(full2));
  assert.ok(parseNarrativeSuccess(collection('?limit=2'), 200, full2));
  assert.equal(parseNarrativeSuccess(collection('?limit=1'), 200, full2), null); // above limit

  const shortWithNext = {
    items: [item(T0, TIES[0] as string)],
    next: { createdAt: T0, clientOperationId: TIES[0] as string },
  };
  assert.ok(parseCollection(shortWithNext));
  assert.equal(
    parseNarrativeSuccess(collection('?limit=2'), 200, shortWithNext),
    null,
  );

  const cursorQuery = (createdAt: string, key: string) =>
    `?createdAt=${createdAt}&clientOperationId=${key}`;
  const page = (createdAt: string, key: string) => ({
    items: [item(createdAt, key)],
    next: null,
  });
  const at = cursorQuery(T0, TIES[1] as string);
  // strictly below the cursor: same timestamp with a smaller key, or an earlier timestamp
  assert.ok(
    parseNarrativeSuccess(collection(at), 200, page(T0, TIES[2] as string)),
  );
  assert.ok(
    parseNarrativeSuccess(
      collection(at),
      200,
      page('2026-03-04T05:06:07.799Z', TIES[0] as string),
    ),
  );
  // equal tuple, same timestamp with a larger key, and a newer timestamp are refused
  for (const refused of [
    page(T0, TIES[1] as string),
    page(T0, TIES[0] as string),
    page('2026-03-04T05:06:07.801Z', TIES[2] as string),
  ]) {
    assert.ok(parseCollection(refused)); // D04-valid on its own
    assert.equal(parseNarrativeSuccess(collection(at), 200, refused), null);
  }

  const duplicate = {
    items: [
      item('2026-03-04T05:06:07.800Z', TIES[0] as string),
      item('2026-03-04T05:06:07.700Z', TIES[0] as string),
    ],
    next: null,
  };
  assert.ok(parseCollection(duplicate)); // distinct dates keep D04 ordering legal
  assert.equal(parseNarrativeSuccess(collection(), 200, duplicate), null);

  const badNext = {
    ...full2,
    next: { createdAt: T0, clientOperationId: TIES[0] as string },
  };
  assert.equal(parseCollection(badNext), null);
  assert.equal(
    parseNarrativeSuccess(collection('?limit=2'), 200, badNext),
    null,
  );
  const malformedNext = {
    ...full2,
    next: { createdAt: 'later', clientOperationId: TIES[1] as string },
  };
  assert.equal(
    parseNarrativeSuccess(collection('?limit=2'), 200, malformedNext),
    null,
  );
  const privateField = {
    items: [{ ...item(T0, TIES[0] as string), owner: KEY }],
    next: null,
  };
  assert.equal(parseNarrativeSuccess(collection(), 200, privateField), null);
  assert.equal(parseNarrativeSuccess(collection(), 202, empty), null);

  const twentyOne = {
    items: Array.from({ length: 21 }, (_, i) => item(T0, itemKey(100 - i))),
    next: null,
  };
  assert.ok(parseCollection(twentyOne));
  assert.equal(parseNarrativeSuccess(collection(), 200, twentyOne), null);
  const twenty = {
    items: Array.from({ length: 20 }, (_, i) => item(T0, itemKey(100 - i))),
    next: { createdAt: T0, clientOperationId: itemKey(81) },
  };
  assert.ok(parseNarrativeSuccess(collection(), 200, twenty));
});

test('domain refusal codes pair exactly with status and route family', () => {
  const put: Array<[NarrativeDomainCode, number]> = [
    ['invalid-command', 400],
    ['not-found', 404],
    ['key-conflict', 409],
    ['stale-choice', 409],
    ['not-eligible', 409],
    ['capacity', 409],
    ['admission-unknown', 503],
  ];
  const get: Array<[NarrativeDomainCode, number]> = [
    ['invalid-command', 400],
    ['not-found', 404],
    ['observation-unavailable', 503],
  ];
  const everyCode: NarrativeDomainCode[] = [
    'invalid-command',
    'not-found',
    'key-conflict',
    'stale-choice',
    'not-eligible',
    'capacity',
    'admission-unknown',
    'observation-unavailable',
  ];
  const families: Array<
    [NarrativeRoute[], Array<[NarrativeDomainCode, number]>]
  > = [
    [[opening, decision], put],
    [[operation, current, scene4, history(), collection()], get],
  ];
  for (const [routes, allowed] of families) {
    for (const candidate of routes) {
      for (const code of everyCode) {
        const status = allowed.find(([name]) => name === code)?.[1];
        const projected = projectNarrativeDomainRefusal(candidate, code);
        if (status === undefined) {
          assert.equal(projected, null, `${candidate.id} ${code}`);
          for (const wrong of [400, 404, 409, 503, 200]) {
            assert.equal(
              parseNarrativeDomainRefusal(candidate, wrong, { code }),
              null,
            );
          }
          continue;
        }
        assert.deepEqual(projected, { status, body: { code } });
        assert.deepEqual(
          parseNarrativeDomainRefusal(candidate, status, { code }),
          {
            status,
            body: { code },
          },
        );
        for (const wrong of [200, 202, 400, 404, 409, 503, 500].filter(
          (s) => s !== status,
        )) {
          assert.equal(
            parseNarrativeDomainRefusal(candidate, wrong, { code }),
            null,
          );
        }
      }
    }
  }
});

test('refusal envelope shape and host-family separation', () => {
  const hidden = {};
  Object.defineProperty(hidden, 'code', {
    value: 'not-found',
    enumerable: false,
  });
  const getter = {
    get code() {
      return 'not-found';
    },
  };
  const bad: unknown[] = [
    { code: 'not-found', message: 'secret stack trace' },
    { code: 'not-found', extra: 1 },
    {},
    [{ code: 'not-found' }],
    ['not-found'],
    null,
    'not-found',
    7,
    { code: 'unknown-code' },
    { code: 7 },
    { code: null },
    { code: 'NOT-FOUND' },
    hidden,
    getter,
    Object.assign(Object.create({ inherited: true }), { code: 'not-found' }),
    { [Symbol('x')]: 1, code: 'not-found' },
  ];
  for (const value of bad) {
    assert.equal(parseNarrativeDomainRefusal(current, 404, value), null);
  }
  assert.equal(
    parseNarrativeDomainRefusal(current, 409, { code: 'web_owner_changed' }),
    null,
  );
  assert.equal(
    parseNarrativeDomainRefusal(opening, 409, { code: 'web_owner_changed' }),
    null,
  );
  assert.equal(
    parseNarrativeDomainRefusal(opening, 503, { code: 'web_unavailable' }),
    null,
  );
  assert.equal(
    parseNarrativeDomainRefusal(current, 503, { code: 'web_unavailable' }),
    null,
  );
  // a success body under a refusal status, and a refusal under a success status
  assert.equal(
    parseNarrativeDomainRefusal(opening, 200, receipt('running')),
    null,
  );
  assert.equal(
    parseNarrativeSuccess(opening, 400, { code: 'not-found' }, openingCommand),
    null,
  );
  assert.equal(
    parseNarrativeSuccess(current, 200, { code: 'not-found' }),
    null,
  );
  assert.equal(
    parseNarrativeSuccess(opening, 202, { code: 'not-found' }, openingCommand),
    null,
  );
  // a refusal never carries anything beyond the closed code
  assert.deepEqual(
    Object.keys(projectNarrativeDomainRefusal(opening, 'capacity')?.body ?? {}),
    ['code'],
  );
});

test('actual 01 framing then 02 route then 04 correlation', () => {
  const encode = (text: string) => new TextEncoder().encode(text);
  const compact = JSON.stringify(receipt('running'));
  const frame = decodeCompactNarrativeJson(encode(compact), 1024);
  assert.ok(frame.ok);
  assert.ok(parseReceipt(frame.value));
  assert.ok(parseNarrativeSuccess(opening, 202, frame.value, openingCommand));

  const noncompact = compact.replace(',"kind"', ', "kind"');
  assert.notEqual(noncompact, compact);
  assert.deepEqual(decodeCompactNarrativeJson(encode(noncompact), 1024), {
    ok: false,
    reason: 'framing',
  });

  const crossed = decodeCompactNarrativeJson(
    encode(JSON.stringify(receipt('running', { key: OTHER_KEY }))),
    1024,
  );
  assert.ok(crossed.ok); // valid compact frame
  assert.ok(parseReceipt(crossed.value)); // valid D04 shape
  assert.equal(
    parseNarrativeSuccess(opening, 202, crossed.value, openingCommand),
    null,
  );
});
