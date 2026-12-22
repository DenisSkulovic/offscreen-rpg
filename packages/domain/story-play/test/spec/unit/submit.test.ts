// Specification: a submission the story could not store is refused before anything is read
// (SP-62). What a submission reads and seals is proved in publication.integration.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { submitBinding } from '../../../src/attempt/submit.js';

it('SP-62 text with a NUL character is named and refused, and the database is asked nothing', async () => {
  const { db, statements } = scriptedDatabase();
  const submit = submitBinding(
    db,
    {
      attemptId: 'attempt',
      storyId: 'story',
      stepId: 'step',
      kind: 'opening',
      mode: 'scripted',
      actorId: 'actor',
      operationId: 'operation',
      executionRef: 'run-1',
      startedAt: new Date(0),
      capMicrousd: 1,
    },
    { steps: 1, toolCalls: 1, tokens: 1 },
  );
  const { outcome } = await submit.invoke(
    {
      title: 'Night\0',
      passage: { text: 'The tide\0 turns.' },
      options: [{ label: 'Wait' }, { label: 'Go' }],
      publish: [],
      remove: [],
      atHand: [],
    },
    { effectKey: 'turn:e0', signal: new AbortController().signal },
  );
  assert.ok(outcome.kind === 'recoverable');
  assert.equal(outcome.code, 'invalid-proposal');
  assert.deepEqual(outcome.detail?.split('; ').sort(), [
    'passage.text: holds a NUL character',
    'title: holds a NUL character',
  ]);
  assert.deepEqual(statements, []);
});
