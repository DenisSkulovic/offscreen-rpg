import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isDualStoryPlayRuntime,
  runtimeFromAuthority,
  scriptedSelectionAllowed,
} from '../../src/execution/story-authority.js';
import { selectionDigest } from '../../src/commands/quotes.js';
import type { EffectiveSelection } from '../../src/schemas/selection.js';
import { writerAdmissionPolicy } from '../../src/writing/route-policy.js';

const SCRIPTED_ROUTE = {
  transport: 'scripted' as const,
  routeId: 'scripted-route',
  routeVersion: '1',
  providerId: 'provider-a',
  modelId: 'model-a',
  issuer: 'synthetic-issuer',
  billingNamespace: 'synthetic-billing',
  endpoint: 'https://synthetic.invalid/v1/chat/completions',
  priceVersion: 'p1',
  unitPrices: {
    inputMicrousdPerMillionTokens: '100',
    outputMicrousdPerMillionTokens: '400',
  },
  maxPhysicalDispatches: 4,
  maxOutputTokensPerStep: 65536,
  capMicrousd: { initialization: '10', opening: '20', continuation: '30' },
};

const LIVE_ROUTE = {
  ...SCRIPTED_ROUTE,
  transport: 'live' as const,
  routeId: 'live-route',
  issuer: 'live-issuer',
  billingNamespace: 'live-billing',
  endpoint: 'https://openrouter.ai/api/v1/chat/completions',
  maxInputTokensPerStep: 128_000,
};

const SCRIPTED_POLICY = writerAdmissionPolicy(SCRIPTED_ROUTE);
const LIVE_POLICY = writerAdmissionPolicy(LIVE_ROUTE);

const dualRuntime = runtimeFromAuthority(
  {
    live: { policy: LIVE_POLICY },
    scripted: { policy: SCRIPTED_POLICY },
  },
  { deployment: 'development-poc', scriptedRuntimeConfigured: true },
);

const profilePin = {
  profileId: '22222222-2222-4222-8222-222222222222',
  revisionId: '33333333-3333-4333-8333-333333333333',
};

const invention = {
  characters: 'broad',
  places: 'broad',
  groups: 'broad',
  worldElements: 'broad',
  history: 'broad',
} as const;

function effective(
  executionMode?: EffectiveSelection['executionMode'],
): EffectiveSelection {
  return {
    kind: 'custom',
    premise: 'A long journey.',
    profilePin,
    references: [],
    creativeSettings: {
      overrides: {},
      invention,
      inventionPreset: 'open-world',
      inventionCeiling: invention,
    },
    inspect: false,
    ...(executionMode === undefined ? {} : { executionMode }),
  };
}

test('dual runtime is detected and scripted selection is dev-only', () => {
  assert.equal(isDualStoryPlayRuntime(dualRuntime.authority), true);
  assert.equal(scriptedSelectionAllowed(dualRuntime), true);
  assert.equal(
    scriptedSelectionAllowed(
      runtimeFromAuthority(
        { live: { policy: LIVE_POLICY }, scripted: { policy: SCRIPTED_POLICY } },
        { deployment: 'production', scriptedRuntimeConfigured: true },
      ),
    ),
    false,
  );
});

test('live and scripted effective selections produce distinct digests', () => {
  assert.notEqual(
    selectionDigest(effective('live')),
    selectionDigest(effective('scripted')),
  );
});

test('legacy effective selection omits executionMode from the digest', () => {
  const legacyDigest = selectionDigest(effective());
  const pinnedDigest = selectionDigest(effective('live'));
  assert.notEqual(legacyDigest, pinnedDigest);
  assert.match(legacyDigest, /^[0-9a-f]{64}$/);
});