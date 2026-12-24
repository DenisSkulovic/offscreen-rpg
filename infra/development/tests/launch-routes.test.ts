// Which command each application's package offers `pnpm dev` and its watch loop.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import { z } from 'zod';

const Manifest = z.object({ scripts: z.record(z.string(), z.string()) });

const LAUNCHER = 'bash ../../scripts/dev.sh';

test.each([
  ['apps/api', 'dev', `${LAUNCHER} api-dev`],
  ['apps/api', 'serve', `${LAUNCHER} api-watch`],
  ['apps/api', 'start', `${LAUNCHER} api-start`],
  ['apps/web', 'dev', `${LAUNCHER} web`],
  ['apps/web', 'serve', `${LAUNCHER} web`],
  ['apps/web', 'build', 'next build'],
  // The Worker's only launch route is the one that admits its database and services.
  ['apps/worker', 'serve', `${LAUNCHER} play worker`],
  ['infra/development', 'serve', `${LAUNCHER} stripe-forward`],
])(
  'package manifests route supported host paths through the public launcher once: %s %s',
  (folder, name, command) => {
    const manifest = readFileSync(
      new URL(`../../../${folder}/package.json`, import.meta.url),
      'utf8',
    );
    assert.equal(Manifest.parse(JSON.parse(manifest)).scripts[name], command);
  },
);
