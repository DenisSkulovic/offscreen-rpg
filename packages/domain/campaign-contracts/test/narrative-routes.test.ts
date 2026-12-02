import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildNarrativeTarget,
  parseNarrativeTarget,
  type NarrativeRoute,
} from '../src/narrative-routes';

// Independent literals; no expectation below is derived from the builder.
const CAMPAIGN = 'abcdef01-2345-4678-89ab-cdef01234567';
const OPERATION = 'fedcba98-7654-4321-a0b1-c2d3e4f50617';
const P = '/api/application/v1';
const CREATED = '2026-01-02T03:04:05.678Z';

type Expected = {
  method: 'GET' | 'PUT';
  target: string;
  route: NarrativeRoute;
  requestCap: 0 | 2048 | 196608;
  responseCap: 1024 | 131072 | 196608;
};

const POSITIVE: readonly Expected[] = [
  {
    method: 'PUT',
    target: `${P}/campaign-launches/${OPERATION}`,
    route: { id: 'opening', clientOperationId: OPERATION },
    requestCap: 196608,
    responseCap: 1024,
  },
  {
    method: 'PUT',
    target: `${P}/campaigns/${CAMPAIGN}/decisions/${OPERATION}`,
    route: {
      id: 'decision',
      campaignId: CAMPAIGN,
      clientOperationId: OPERATION,
    },
    requestCap: 2048,
    responseCap: 1024,
  },
  {
    method: 'GET',
    target: `${P}/campaign-operations/${OPERATION}`,
    route: { id: 'operation', clientOperationId: OPERATION },
    requestCap: 0,
    responseCap: 1024,
  },
  {
    method: 'GET',
    target: `${P}/campaigns/${CAMPAIGN}`,
    route: { id: 'current', campaignId: CAMPAIGN },
    requestCap: 0,
    responseCap: 131072,
  },
  {
    method: 'GET',
    target: `${P}/campaigns/${CAMPAIGN}/scenes/1`,
    route: { id: 'scene', campaignId: CAMPAIGN, sequence: 1 },
    requestCap: 0,
    responseCap: 131072,
  },
  {
    method: 'GET',
    target: `${P}/campaigns/${CAMPAIGN}/scenes/2048`,
    route: { id: 'scene', campaignId: CAMPAIGN, sequence: 2048 },
    requestCap: 0,
    responseCap: 131072,
  },
  // history: none, limit, before, limit and before
  {
    method: 'GET',
    target: `${P}/campaigns/${CAMPAIGN}/history`,
    route: { id: 'history', campaignId: CAMPAIGN },
    requestCap: 0,
    responseCap: 131072,
  },
  {
    method: 'GET',
    target: `${P}/campaigns/${CAMPAIGN}/history?limit=1`,
    route: { id: 'history', campaignId: CAMPAIGN, limit: 1 },
    requestCap: 0,
    responseCap: 131072,
  },
  {
    method: 'GET',
    target: `${P}/campaigns/${CAMPAIGN}/history?before=2`,
    route: { id: 'history', campaignId: CAMPAIGN, beforeSequence: 2 },
    requestCap: 0,
    responseCap: 131072,
  },
  {
    method: 'GET',
    target: `${P}/campaigns/${CAMPAIGN}/history?limit=50&before=2048`,
    route: {
      id: 'history',
      campaignId: CAMPAIGN,
      limit: 50,
      beforeSequence: 2048,
    },
    requestCap: 0,
    responseCap: 131072,
  },
  // collection: none, limit, complete cursor, limit and cursor
  {
    method: 'GET',
    target: `${P}/campaigns`,
    route: { id: 'collection' },
    requestCap: 0,
    responseCap: 196608,
  },
  {
    method: 'GET',
    target: `${P}/campaigns?limit=1`,
    route: { id: 'collection', limit: 1 },
    requestCap: 0,
    responseCap: 196608,
  },
  {
    method: 'GET',
    target: `${P}/campaigns?createdAt=${CREATED}&clientOperationId=${OPERATION}`,
    route: {
      id: 'collection',
      cursor: { createdAt: CREATED, clientOperationId: OPERATION },
    },
    requestCap: 0,
    responseCap: 196608,
  },
  {
    method: 'GET',
    target: `${P}/campaigns?limit=50&createdAt=${CREATED}&clientOperationId=${OPERATION}`,
    route: {
      id: 'collection',
      limit: 50,
      cursor: { createdAt: CREATED, clientOperationId: OPERATION },
    },
    requestCap: 0,
    responseCap: 196608,
  },
];

test('seven routes parse and build to exact literal descriptors with fixed caps', () => {
  assert.equal(new Set(POSITIVE.map((entry) => entry.route.id)).size, 7);
  for (const entry of POSITIVE) {
    const expected = {
      route: entry.route,
      method: entry.method,
      target: entry.target,
      requestCap: entry.requestCap,
      responseCap: entry.responseCap,
    };
    assert.deepEqual(
      parseNarrativeTarget(entry.method, entry.target),
      expected,
      entry.target,
    );
    assert.deepEqual(buildNarrativeTarget(entry.route), expected, entry.target);
  }
});

test('the exact target but a wrong method is never recognized', () => {
  for (const entry of POSITIVE) {
    const wrong = entry.method === 'GET' ? ['PUT'] : ['GET'];
    for (const method of [
      ...wrong,
      'POST',
      'HEAD',
      'OPTIONS',
      'DELETE',
      'PATCH',
      'get',
      'put',
      '',
    ]) {
      assert.equal(parseNarrativeTarget(method, entry.target), null);
    }
  }
});

test('prefix, case, slash, encoding, fragment and character-class negatives', () => {
  const upperCampaign = CAMPAIGN.toUpperCase();
  const negatives = [
    `/api/application/v2/campaigns`,
    `/api/application/campaigns`,
    `/api/Application/v1/campaigns`,
    `/API/application/v1/campaigns`,
    `/application/v1/campaigns`,
    `${P}`,
    `${P}/`,
    `${P}/campaigns/`,
    `${P}/campaigns/${CAMPAIGN}/`,
    `${P}//campaigns`,
    `${P}/campaigns//history`,
    `${P}/Campaigns`,
    `${P}/campaigns/${CAMPAIGN}/History`,
    `${P}/campaigns/${CAMPAIGN}/history/`,
    `${P}/campaigns/${CAMPAIGN}/scenes`,
    `${P}/campaigns/${CAMPAIGN}/scenes/1/`,
    `${P}/campaigns/${CAMPAIGN}/scenes/1/extra`,
    `${P}/campaigns/${CAMPAIGN}/unknown`,
    `${P}/unknown`,
    `${P}/campaigns/${CAMPAIGN.replace('-', '%2d')}`,
    `${P}/campaigns%2F${CAMPAIGN}`,
    `${P}/campaigns/${CAMPAIGN}#frag`,
    `${P}/campaigns#frag`,
    `${P}/campaigns/${CAMPAIGN}%20`,
    ` ${P}/campaigns`,
    `${P}/campaigns `,
    `${P}/campaigns\n`,
    `${P}/campaigns\u0000`,
    `${P}/campaigns\u007f`,
    `${P}/campaigns/é`,
    `${P}/campaigns/${CAMPAIGN} `,
    `http://example.test${P}/campaigns`,
    `${P}/campaigns/../campaigns`,
    `${P}/campaigns/./${CAMPAIGN}`,
    `${P}/campaigns/${upperCampaign}`,
  ];
  for (const target of negatives) {
    assert.equal(parseNarrativeTarget('GET', target), null, target);
    assert.equal(parseNarrativeTarget('PUT', target), null, target);
  }
});

test('identifier and number negatives', () => {
  const badIds = [
    CAMPAIGN.toUpperCase(),
    '11111111-1111-3111-8111-111111111111', // not version 4
    '11111111-1111-4111-c111-111111111111', // wrong variant
    '11111111-1111-4111-8111-11111111111', // short
    '11111111-1111-4111-8111-1111111111111', // long
    '11111111111141118111111111111111', // no hyphens
    'not-a-uuid',
  ];
  for (const id of badIds) {
    assert.equal(parseNarrativeTarget('GET', `${P}/campaigns/${id}`), null, id);
    assert.equal(
      parseNarrativeTarget('PUT', `${P}/campaign-launches/${id}`),
      null,
      id,
    );
    assert.equal(
      parseNarrativeTarget('GET', `${P}/campaign-operations/${id}`),
      null,
      id,
    );
    assert.equal(
      parseNarrativeTarget('PUT', `${P}/campaigns/${CAMPAIGN}/decisions/${id}`),
      null,
      id,
    );
  }
  for (const sequence of [
    '0',
    '00',
    '01',
    '+1',
    '-1',
    '1.0',
    '1e1',
    '0x1',
    '2049',
    '9999',
    '99999999999999999999',
    'one',
  ]) {
    assert.equal(
      parseNarrativeTarget(
        'GET',
        `${P}/campaigns/${CAMPAIGN}/scenes/${sequence}`,
      ),
      null,
      sequence,
    );
    assert.equal(
      parseNarrativeTarget(
        'GET',
        `${P}/campaigns/${CAMPAIGN}/history?before=${sequence}`,
      ),
      null,
      sequence,
    );
  }
  for (const limit of [
    '0',
    '51',
    '100',
    '01',
    '050',
    '-1',
    '+1',
    '1.5',
    '',
    '9999999999',
  ]) {
    assert.equal(
      parseNarrativeTarget('GET', `${P}/campaigns?limit=${limit}`),
      null,
      limit,
    );
    assert.equal(
      parseNarrativeTarget(
        'GET',
        `${P}/campaigns/${CAMPAIGN}/history?limit=${limit}`,
      ),
      null,
      limit,
    );
  }
});

test('query negatives: no normalization, order, duplication or extra form', () => {
  const history = `${P}/campaigns/${CAMPAIGN}/history`;
  const cursor = `createdAt=${CREATED}&clientOperationId=${OPERATION}`;
  const negatives = [
    `${history}?`,
    `${history}?&`,
    `${history}?limit`,
    `${history}?limit=`,
    `${history}?=1`,
    `${history}?limit=1&`,
    `${history}?limit=1&limit=1`,
    `${history}?before=1&limit=1`, // out of order
    `${history}?limit=1&before=1&before=1`,
    `${history}?limit=1&after=1`,
    `${history}?unknown=1`,
    `${history}?limit==1`,
    `${history}?limit=1=2`,
    `${history}?limit=1?before=1`,
    `${history}?limit=%31`,
    `${history}?limit=+1`,
    `${history}?Limit=1`,
    `${P}/campaigns?`,
    `${P}/campaigns?limit=1&limit=2`,
    `${P}/campaigns?before=1`,
    `${P}/campaigns?${cursor}&limit=1`, // out of order
    `${P}/campaigns?clientOperationId=${OPERATION}&createdAt=${CREATED}`,
    `${P}/campaigns?createdAt=${CREATED}`, // partial
    `${P}/campaigns?clientOperationId=${OPERATION}`, // partial
    `${P}/campaigns?limit=1&createdAt=${CREATED}`, // partial
    `${P}/campaigns?${cursor}&extra=1`,
    `${P}/campaigns?${cursor}&${cursor}`,
    `${P}/campaigns?createdAt=${CREATED}&clientOperationId=${OPERATION}=`,
    `${P}/campaigns?createdAt=${CREATED.replace(':', '%3A')}&clientOperationId=${OPERATION}`,
    // query on routes that take none
    `${P}/campaigns/${CAMPAIGN}?limit=1`,
    `${P}/campaigns/${CAMPAIGN}?`,
    `${P}/campaigns/${CAMPAIGN}/scenes/1?limit=1`,
    `${P}/campaign-operations/${OPERATION}?limit=1`,
  ];
  for (const target of negatives) {
    assert.equal(parseNarrativeTarget('GET', target), null, target);
  }
  for (const target of [
    `${P}/campaign-launches/${OPERATION}?limit=1`,
    `${P}/campaign-launches/${OPERATION}?`,
    `${P}/campaigns/${CAMPAIGN}/decisions/${OPERATION}?x=1`,
  ]) {
    assert.equal(parseNarrativeTarget('PUT', target), null, target);
  }
});

test('cursor timestamps and identity are validated by the actual D04 parser', () => {
  const bad = [
    '2026-01-02T03:04:05Z', // no milliseconds
    '2026-01-02T03:04:05.67Z', // two fractional digits
    '2026-01-02T03:04:05.6789Z', // four fractional digits
    '2026-01-02T03:04:05.678-02:00', // offset
    '2026-01-02T03:04:05.678z', // lowercase designator
    '2026-01-02 03:04:05.678Z', // whitespace separator is not ASCII-visible
    '2026-02-30T03:04:05.678Z', // impossible date
    '2026-13-01T03:04:05.678Z', // impossible month
    '2026-01-02T25:04:05.678Z', // impossible hour
    '2026-1-2T03:04:05.678Z',
    '20260102T030405.678Z',
    'yesterday',
  ];
  for (const createdAt of bad) {
    assert.equal(
      parseNarrativeTarget(
        'GET',
        `${P}/campaigns?createdAt=${createdAt}&clientOperationId=${OPERATION}`,
      ),
      null,
      createdAt,
    );
  }
  assert.equal(
    parseNarrativeTarget(
      'GET',
      `${P}/campaigns?createdAt=${CREATED}&clientOperationId=${OPERATION.toUpperCase()}`,
    ),
    null,
  );
});

test('overlong targets and valid-prefix garbage return null', () => {
  const valid = `${P}/campaigns/${CAMPAIGN}/history?limit=1`;
  assert.notEqual(parseNarrativeTarget('GET', valid), null);
  assert.equal(
    parseNarrativeTarget('GET', `${valid}&x=${'a'.repeat(260)}`),
    null,
  );
  assert.equal(parseNarrativeTarget('GET', `${valid}garbage`), null);
  assert.equal(parseNarrativeTarget('GET', `${valid}&before=1garbage`), null);
  assert.equal(
    parseNarrativeTarget('GET', `${P}/campaigns/${CAMPAIGN}x`),
    null,
  );
  assert.equal(parseNarrativeTarget('GET', `${P}${'/a'.repeat(200)}`), null);
  assert.equal(parseNarrativeTarget('GET', 'a'.repeat(100_000)), null);
});

test('builder refuses invalid typed values and unknown routes', () => {
  const invalid: unknown[] = [
    { id: 'opening', clientOperationId: CAMPAIGN.toUpperCase() },
    { id: 'opening', clientOperationId: 7 },
    { id: 'decision', campaignId: 'bad', clientOperationId: OPERATION },
    { id: 'decision', campaignId: CAMPAIGN, clientOperationId: 'bad' },
    { id: 'operation', clientOperationId: '' },
    { id: 'current', campaignId: 'bad' },
    { id: 'history', campaignId: CAMPAIGN, limit: 0 },
    { id: 'history', campaignId: CAMPAIGN, limit: 51 },
    { id: 'history', campaignId: CAMPAIGN, limit: 1.5 },
    { id: 'history', campaignId: CAMPAIGN, limit: Number.NaN },
    { id: 'history', campaignId: CAMPAIGN, limit: '5' },
    { id: 'history', campaignId: CAMPAIGN, beforeSequence: 0 },
    { id: 'history', campaignId: CAMPAIGN, beforeSequence: 2049 },
    { id: 'history', campaignId: CAMPAIGN, beforeSequence: -0 },
    { id: 'scene', campaignId: CAMPAIGN, sequence: 0 },
    { id: 'scene', campaignId: CAMPAIGN, sequence: 2049 },
    { id: 'scene', campaignId: CAMPAIGN, sequence: 1.5 },
    { id: 'scene', campaignId: CAMPAIGN },
    { id: 'collection', limit: 0 },
    { id: 'collection', limit: 51 },
    { id: 'collection', cursor: { createdAt: CREATED } },
    {
      id: 'collection',
      cursor: {
        createdAt: '2026-01-02T03:04:05Z',
        clientOperationId: OPERATION,
      },
    },
    {
      id: 'collection',
      cursor: { createdAt: CREATED, clientOperationId: 'bad' },
    },
    {
      id: 'collection',
      cursor: { createdAt: CREATED, clientOperationId: OPERATION, extra: 1 },
    },
    { id: 'unknown' },
    { id: 'toString' },
    { id: '__proto__' },
    { id: 'constructor' },
  ];
  for (const route of invalid) {
    assert.equal(
      buildNarrativeTarget(route as NarrativeRoute),
      null,
      JSON.stringify(route),
    );
  }
});

test('callers cannot select methods or caps', () => {
  const smuggled = {
    id: 'current',
    campaignId: CAMPAIGN,
    method: 'PUT',
    responseCap: 1,
    requestCap: 196608,
  } as unknown as NarrativeRoute;
  const built = buildNarrativeTarget(smuggled);
  assert.ok(built);
  assert.equal(built.method, 'GET');
  assert.equal(built.requestCap, 0);
  assert.equal(built.responseCap, 131072);
  assert.equal(built.target, `${P}/campaigns/${CAMPAIGN}`);
});
