import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agrees } from './creation.rules.js';
import { requestIntent } from './identity.rules.js';

// A create-story intent exactly as it was stored before a storyteller prompt existed.
const EARLIER_INTENT =
  '{"action":"create-story","actor":"alice","input":{"direction":"Begin at dawn.","profile":"default","references":[],"title":"A story"},"v":2}';

test('STY-9 STY-4 a receipt stored without a storyteller prompt still replays, and a request that names one conflicts', () => {
  const request = {
    title: 'A story',
    profile: 'default',
    direction: 'Begin at dawn.',
    references: [],
  };
  assert.equal(agrees(request, EARLIER_INTENT), true);
  const edited = { ...request, storytellerPrompt: 'Like a pirate.' };
  assert.equal(agrees(edited, EARLIER_INTENT), false);
});

test('STY-4 STY-9 a request agrees with its own intent and with none that differs in one field', () => {
  const request = {
    title: 'A story',
    profile: 'default',
    direction: 'Begin at dawn.',
    references: ['a', 'b'],
    storytellerPrompt: 'Like a pirate.',
  };
  const intent = requestIntent('create-story', { userId: 'u1' }, request);
  assert.equal(agrees(request, intent), true);
  for (const change of [
    { title: 'Other' },
    { profile: { profileId: 'p', revisionId: 'r' } },
    { direction: 'Elsewhere.' },
    { references: ['b', 'a'] },
    { storytellerPrompt: 'Like a parrot.' },
    { storytellerPrompt: undefined },
  ]) {
    assert.equal(
      agrees({ ...request, ...change }, intent),
      false,
      JSON.stringify(change),
    );
  }
});

test('STY-4 STY-30 an intent of another version never agrees, and a named pin agrees whatever its key order', () => {
  const request = {
    title: 'A story',
    profile: { profileId: 'p', revisionId: 'r' },
    direction: 'Begin at dawn.',
    references: [],
  };
  const intent = requestIntent('create-story', { userId: 'u1' }, request);
  assert.equal(agrees(request, intent.replace('"v":2', '"v":1')), false);
  assert.equal(
    agrees(
      { ...request, profile: { revisionId: 'r', profileId: 'p' } },
      intent,
    ),
    true,
  );
});
