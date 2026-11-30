import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const ARTIFACT_PROFILE_KEY = 'OFFSCREEN_WEB_ARTIFACT_PROFILE';
export const LOCAL_LOOPBACK_ORIGIN = 'http://127.0.0.1:3001';

/** Equal to LEGACY_FAMILIES in apps/web/next.config.ts. */
export const LOCAL_FAMILIES = [
  'me',
  'auth',
  'stories',
  'drafts',
  'storytellers',
  'admin',
  'chamber-tools',
  'terminal-auth',
  'health',
  'web/v1',
];

const PHASES = ['beforeFiles', 'afterFiles', 'fallback'];

function fail(message) {
  throw new Error(`artifact verification failed: ${message}`);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** @param {string} path */
function readJson(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    fail(`cannot read ${path}: ${error && error.code ? error.code : 'error'}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    return fail(`malformed JSON in ${path}`);
  }
}

/**
 * Normalize routes-manifest rewrites into the three phases. A bare array is
 * Next's afterFiles shorthand. Anything else is rejected.
 * @param {unknown} manifest
 * @returns {Record<'beforeFiles'|'afterFiles'|'fallback', Array<{source:string,destination:string}>>}
 */
export function readRewritePhases(manifest) {
  if (!isObject(manifest)) fail('routes manifest is not an object');
  const rewrites = manifest.rewrites;
  let phases;
  if (Array.isArray(rewrites)) {
    phases = { beforeFiles: [], afterFiles: rewrites, fallback: [] };
  } else if (isObject(rewrites)) {
    for (const key of Object.keys(rewrites)) {
      if (!PHASES.includes(key)) fail(`unknown rewrite phase ${key}`);
    }
    phases = {
      beforeFiles: rewrites.beforeFiles ?? [],
      afterFiles: rewrites.afterFiles ?? [],
      fallback: rewrites.fallback ?? [],
    };
  } else {
    return fail('routes manifest has no rewrites object');
  }
  for (const phase of PHASES) {
    const list = phases[phase];
    if (!Array.isArray(list)) fail(`rewrite phase ${phase} is not an array`);
    for (const entry of list) {
      if (
        !isObject(entry) ||
        typeof entry.source !== 'string' ||
        typeof entry.destination !== 'string'
      ) {
        fail(`malformed rewrite entry in ${phase}`);
      }
    }
  }
  return phases;
}

/**
 * @param {unknown} required parsed required-server-files.json
 * @returns {{profile: unknown, env: Record<string, unknown>}}
 */
function readMarker(required) {
  if (!isObject(required) || !isObject(required.config)) {
    fail('required-server-files has no config object');
  }
  const env = required.config.env;
  if (!isObject(env)) fail('required-server-files config.env missing');
  return { profile: env[ARTIFACT_PROFILE_KEY], env };
}

function isExternal(destination) {
  return /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(destination);
}

/**
 * Release artifact: marker exactly release-edge, no baked origin, zero
 * external or /api rewrites in every phase.
 */
export function assertReleaseArtifact({ routesManifest, requiredServerFiles }) {
  const { profile, env } = readMarker(requiredServerFiles);
  if (profile !== 'release-edge') {
    fail(`artifact profile must be release-edge (got ${JSON.stringify(profile)})`);
  }
  const keys = Object.keys(env);
  if (keys.length !== 1 || keys[0] !== ARTIFACT_PROFILE_KEY) {
    fail('config.env must contain only the artifact profile marker');
  }
  const phases = readRewritePhases(routesManifest);
  for (const phase of PHASES) {
    for (const { source, destination } of phases[phase]) {
      if (isExternal(destination) || /^\/api(?:\/|$)/.test(source)) {
        fail(`release artifact has ${phase} rewrite ${source} -> ${destination}`);
      }
    }
  }
  const baked = JSON.stringify([requiredServerFiles, routesManifest]);
  if (/svc\.cluster\.local|127\.0\.0\.1|localhost|API_PROXY_ORIGIN|API_INTERNAL_ORIGIN/i.test(baked)) {
    fail('release artifact contains a baked API origin or namespace');
  }
}

/**
 * Local-compat artifact: marker local-compat and exactly the fixed literal
 * loopback scoped family rewrites in afterFiles; never a catch-all.
 */
export function assertLocalCompatArtifact({ routesManifest, requiredServerFiles }) {
  const { profile } = readMarker(requiredServerFiles);
  if (profile !== 'local-compat') {
    fail(`artifact profile must be local-compat (got ${JSON.stringify(profile)})`);
  }
  const phases = readRewritePhases(routesManifest);
  if (phases.beforeFiles.length || phases.fallback.length) {
    fail('local-compat rewrites must be afterFiles only');
  }
  const expected = LOCAL_FAMILIES.flatMap((family) => [
    { source: `/api/${family}`, destination: `${LOCAL_LOOPBACK_ORIGIN}/api/${family}` },
    {
      source: `/api/${family}/:path*`,
      destination: `${LOCAL_LOOPBACK_ORIGIN}/api/${family}/:path*`,
    },
  ]);
  const actual = phases.afterFiles.map(({ source, destination }) => ({ source, destination }));
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    fail('local-compat rewrites differ from the fixed loopback family set');
  }
}

/** Read `<nextDir>/routes-manifest.json` and `required-server-files.json`. */
export function readArtifact(nextDir) {
  return {
    routesManifest: readJson(join(nextDir, 'routes-manifest.json')),
    requiredServerFiles: readJson(join(nextDir, 'required-server-files.json')),
  };
}

/**
 * @param {string} nextDir built `.next` directory
 * @param {'release-edge'|'local-compat'} [profile]
 */
export function verifyArtifactDir(nextDir, profile = 'release-edge') {
  const artifact = readArtifact(nextDir);
  if (profile === 'release-edge') assertReleaseArtifact(artifact);
  else if (profile === 'local-compat') assertLocalCompatArtifact(artifact);
  else fail(`unknown expected profile ${profile}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [nextDir, profile] = process.argv.slice(2);
  if (!nextDir) {
    console.error('usage: verify-production-rewrite.mjs <.next dir> [release-edge|local-compat]');
    process.exit(2);
  }
  verifyArtifactDir(nextDir, profile);
  console.log(`artifact ok: ${profile ?? 'release-edge'}`);
}
