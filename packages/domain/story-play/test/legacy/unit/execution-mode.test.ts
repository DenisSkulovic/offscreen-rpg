import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  scriptedSelectionAllowed,
  storyPlayRuntime,
} from '../../../src/legacy/execution/story-authority.js';
import { selectionDigest } from '../../../src/legacy/commands/quotes.js';
import type { EffectiveSelection } from '../../../src/legacy/schemas/selection.js';
const dualRuntime = storyPlayRuntime({
  deployment: 'development-poc',
  scriptedRuntimeConfigured: true,
});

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

test('scripted selection is dev-only when a scripted invoker is configured', () => {
  assert.equal(scriptedSelectionAllowed(dualRuntime), true);
  assert.equal(
    scriptedSelectionAllowed(
      storyPlayRuntime({
        deployment: 'production',
        scriptedRuntimeConfigured: true,
      }),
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
