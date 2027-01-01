import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as execution from '@offscreen/models/execution';
import * as schemas from '@offscreen/models/schemas';
import { expect, test } from 'vitest';

// The built package, as a consumer resolves it.
const CONSUMER = createRequire(import.meta.url);

test('MOD-33 the execution entry exports at runtime exactly its five names', () => {
  const names = Object.keys(execution).sort();

  expect(names).toStrictEqual([
    'AnswerReplayState',
    'TransportRefusedError',
    'createModelServices',
    'createScriptedReply',
    'decideCharge',
  ]);
});

test('MOD-185 the schemas entry exports at runtime exactly its two names', () => {
  const names = Object.keys(schemas).sort();

  expect(names).toStrictEqual(['modelSettingsSchema', 'toModelRoute']);
});

test('MOD-34 the package manifest can be read', () => {
  const path = CONSUMER.resolve('@offscreen/models/package.json');

  const manifest: unknown = JSON.parse(readFileSync(path, 'utf8'));

  expect(manifest).toMatchObject({ name: '@offscreen/models' });
});
