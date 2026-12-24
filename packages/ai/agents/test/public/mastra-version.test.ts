// AGT-66: the exported version names the installed package.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'vitest';
import { z } from 'zod';
import { MASTRA_TOOL_VERSION } from '../../dist/src/composition/index.js';

const manifestSchema = z.looseObject({
  name: z.string().optional(),
  version: z.string().optional(),
});

test('AGT-66 MASTRA_TOOL_VERSION equals the installed @mastra/core version', () => {
  let dir = createRequire(import.meta.url).resolve('@mastra/core/workspace');
  let version: string | undefined;
  while (version === undefined && dir.includes('/')) {
    dir = dir.replace(/\/[^/]+$/, '');
    try {
      const parsed = manifestSchema.parse(
        JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')),
      );
      if (parsed.name === '@mastra/core') {
        version = parsed.version;
      }
    } catch {
      // keep climbing
    }
  }
  assert.equal(MASTRA_TOOL_VERSION, `@mastra/core@${String(version)}`);
});
