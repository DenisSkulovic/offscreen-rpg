// What the build's bundle command writes: the built command, run as the image's build runs it.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished, test } from 'vitest';
import { writeWorkflowBundle } from '../fixtures/workflow-bundle.js';

test('WRK-91 the bundle holds the role’s Workflows and the failure converter, and no source text', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'worker-bundle-'));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'workflows.js');

  writeWorkflowBundle(path);
  const code = await readFile(path, 'utf8');

  const map = Buffer.from(
    code.slice(code.lastIndexOf('base64,') + 'base64,'.length),
    'base64',
  ).toString();
  assert.match(code, /story-play\/dist\/src\/worker\/story-play\.workflow\.js/);
  assert.match(code, /temporal-payloads\/dist\/failure-converter\.entry\.js/);
  assert.match(map, /"mappings"/);
  assert.doesNotMatch(map, /"sourcesContent"/);
});
