import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideLane, type LaneFacts } from '../../src/db/queries.js';
import { adminCommandSchema, canonicalDigest } from '../../src/schemas.js';

const digest = (value: unknown): string => canonicalDigest(value);

const livePrice = 'b'.repeat(64);

const scriptedLane = (overrides: Partial<LaneFacts> = {}): LaneFacts => ({
  transport: 'scripted',
  mode: 'synthetic_only',
  lastResumeRevision: 1n,
  routeApprovals: [
    { routeId: 'r', routeVersion: 'v', providerId: 'p', modelId: 'm' },
  ],
  unresolvedEffect: false,
  unacknowledgedHold: false,
  maxHoldRevision: null,
  ...overrides,
});

const liveLane = (overrides: Partial<LaneFacts> = {}): LaneFacts => ({
  transport: 'live',
  mode: 'live_enabled',
  lastResumeRevision: 1n,
  routeApprovals: [
    {
      routeId: 'r',
      routeVersion: 'v',
      providerId: 'p',
      modelId: 'm',
      priceDigest: livePrice,
    },
  ],
  unresolvedEffect: false,
  unacknowledgedHold: false,
  maxHoldRevision: null,
  ...overrides,
});

const scriptedCtx = {
  transport: 'scripted' as const,
  routeId: 'r',
  routeVersion: 'v',
  providerId: 'p',
  modelId: 'm',
  priceDigest: 'a'.repeat(64),
};

const liveCtx = { ...scriptedCtx, transport: 'live' as const, priceDigest: livePrice };

test('historical create_lane and resume_lane digests omit optional transport', () => {
  const base = {
    commandId: '00000000-0000-4000-8000-000000000001',
    operatorId: 'operator-1',
    reason: 'fixture',
    evidenceDigest: 'a'.repeat(64),
  };
  const create = adminCommandSchema.parse({
    ...base,
    kind: 'create_lane',
    issuer: 'issuer',
    billingNamespace: 'ns',
  });
  const resume = adminCommandSchema.parse({
    ...base,
    kind: 'resume_lane',
    laneId: '00000000-0000-4000-8000-000000000002',
    expectedRevision: '1',
  });
  const createWithTransport = adminCommandSchema.parse({
    ...create,
    transport: 'scripted',
  });
  assert.notEqual(digest(create), digest(createWithTransport));
  assert.equal(digest(create), digest({ ...create }));
  assert.equal(
    digest(resume),
    digest(
      adminCommandSchema.parse({
        ...base,
        kind: 'resume_lane',
        laneId: '00000000-0000-4000-8000-000000000002',
        expectedRevision: '1',
      }),
    ),
  );
});

test('decideLane refuses malformed stored route approvals', () => {
  assert.equal(
    decideLane(
      scriptedLane({ routeApprovals: [null] }),
      scriptedCtx,
    ),
    'route_not_approved',
  );
  assert.equal(
    decideLane(
      scriptedLane({
        routeApprovals: [
          {
            routeId: 'r',
            routeVersion: 'v',
            providerId: 'p',
            modelId: 'm',
            priceDigest: 'c'.repeat(64),
          },
        ],
      }),
      scriptedCtx,
    ),
    'route_not_approved',
  );
});

test('decideLane enforces transport, enabled mode and live price digest', () => {
  assert.equal(decideLane(scriptedLane(), scriptedCtx), undefined);
  assert.equal(
    decideLane(scriptedLane({ mode: 'disabled' }), scriptedCtx),
    'lane_not_synthetic',
  );
  assert.equal(
    decideLane(scriptedLane(), { ...scriptedCtx, transport: 'live' }),
    'lane_transport_mismatch',
  );
  assert.equal(
    decideLane(liveLane(), liveCtx),
    'live_spending_authority_missing',
  );
  assert.equal(
    decideLane(
      liveLane({ mode: 'disabled' }),
      liveCtx,
    ),
    'lane_not_live_enabled',
  );
  assert.equal(
    decideLane(liveLane(), { ...liveCtx, priceDigest: 'c'.repeat(64) }),
    'live_price_digest_mismatch',
  );
});