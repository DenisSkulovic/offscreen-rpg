// AGT-66: the exported version names the installed package.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { MASTRA_TOOL_VERSION } from '../../dist/composition/index.js';

test('AGT-66 MASTRA_TOOL_VERSION equals the installed @mastra/core version', () => {
  let dir = createRequire(import.meta.url).resolve('@mastra/core/workspace');
  let manifest;
  while (manifest === undefined) {
    dir = dir.replace(/\/[^/]+$/, '');
    try {
      const parsed = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8'));
      if (parsed.name === '@mastra/core') {
        manifest = parsed;
      }
    } catch {
      // keep climbing
    }
  }
  assert.equal(MASTRA_TOOL_VERSION, `@mastra/core@${manifest.version}`);
});
