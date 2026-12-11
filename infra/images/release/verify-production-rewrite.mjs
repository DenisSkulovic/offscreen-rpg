import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const PHASES = ['beforeFiles', 'afterFiles', 'fallback'];

function fail(message) {
  throw new Error(`artifact verification failed: ${message}`);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * A release Web artifact carries no rewrites: the Gateway owns the single `/api` prefix.
 * Accepts Next's empty-array shorthand or exactly the three native phases, all empty;
 * anything else (extra phase, any rewrite, malformed shape) is refused.
 */
export function assertReleaseArtifact(routesManifest) {
  if (!isObject(routesManifest)) fail('routes manifest is not an object');
  const { rewrites } = routesManifest;
  if (Array.isArray(rewrites)) {
    if (rewrites.length) fail('release artifact has rewrites');
    return;
  }
  if (!isObject(rewrites)) fail('routes manifest has no rewrites');
  for (const [phase, list] of Object.entries(rewrites)) {
    if (!PHASES.includes(phase)) fail(`unknown rewrite phase ${phase}`);
    if (!Array.isArray(list)) fail(`rewrite phase ${phase} is not an array`);
    if (list.length) fail(`release artifact has ${phase} rewrites`);
  }
}

/** Read `<nextDir>/routes-manifest.json` and assert the release shape. */
export function verifyArtifactDir(nextDir) {
  let manifest;
  try {
    manifest = JSON.parse(
      readFileSync(join(nextDir, 'routes-manifest.json'), 'utf8'),
    );
  } catch {
    fail(`cannot read a valid routes-manifest.json in ${nextDir}`);
  }
  assertReleaseArtifact(manifest);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [nextDir] = process.argv.slice(2);
  if (!nextDir) {
    console.error('usage: verify-production-rewrite.mjs <.next dir>');
    process.exit(2);
  }
  verifyArtifactDir(nextDir);
  console.log('artifact ok: no rewrites');
}
