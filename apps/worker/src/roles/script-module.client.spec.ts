import assert from 'node:assert/strict';
import { relative } from 'node:path';
import { test } from 'vitest';
import { fileURLToPath } from 'node:url';
import { ConfigurationError } from '../config/env.errors.js';
import { ScriptModuleClient } from './script-module.client.js';

/** The fixtures are loaded as files, so the real module loader reads them. */
const fixture = (name: string) =>
  fileURLToPath(new URL(`../../test/fixtures/${name}`, import.meta.url));
const client = new ScriptModuleClient();
const refused = (error: unknown) => {
  assert.ok(error instanceof ConfigurationError);
  assert.equal(
    error.message,
    'Invalid Worker configuration: MODELS_SCRIPT_MODULE',
  );
  return true;
};
const wire = new TextEncoder().encode('request bytes');
const { signal } = new AbortController();

test('WRK-50: the script module is loaded with both its answers', async () => {
  const { script, generation } = await client.load(fixture('script.mjs'));
  assert.ok((await script(wire)) instanceof Response);
  assert.ok((await generation('id', signal)) instanceof Response);
});

test('WRK-50: each answer is given the request or the generation id it was asked for', async () => {
  const answers = await client.load(fixture('script-echo.mjs'));
  assert.equal(await (await answers.script(wire)).text(), 'request bytes');
  assert.equal(
    await (await answers.generation('gen-7', signal)).text(),
    'gen-7',
  );
});

test('WRK-50: a module is named relative to the working directory', async () => {
  const answers = await client.load(
    relative(process.cwd(), fixture('script.mjs')),
  );
  assert.ok((await answers.generation('id', signal)) instanceof Response);
});

test('WRK-50: a module that is missing or lacks an answer is refused', async () => {
  for (const module of [
    undefined,
    fixture('none.mjs'),
    fixture('script-incomplete.mjs'),
    fixture('script-values.mjs'),
    fixture('script-half.mjs'),
  ]) {
    await assert.rejects(client.load(module), refused);
  }
});

test('WRK-50: an answer that is no Response is refused when it is asked for', async () => {
  const wrong = await client.load(fixture('script-wrong-answer.mjs'));
  await assert.rejects(async () => wrong.script(wire), refused);
  await assert.rejects(async () => wrong.generation('id', signal), refused);
});

test('WRK-50 MOD-22: a read of a generation that is stopped is told so', async () => {
  const answers = await client.load(fixture('script-echo.mjs'));
  const stopped = await answers.generation('gen-7', AbortSignal.abort());
  assert.equal(await stopped.text(), 'gen-7 stopped');
});
