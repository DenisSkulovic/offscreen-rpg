#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runStackPreflight } from './stack-preflight.mjs';
import { CONTEXT_NAME } from './stack-pins.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OWNED_RESOURCES_PATH = join(
  REPO_ROOT,
  'infra/environments/release/owned-app-resources.json',
);

/** @typedef {'down'} StackLifecycleCommand */

/** @typedef {{
 *   clusterPresent: boolean,
 *   migration: 'absent' | 'running' | 'complete' | 'failed' | 'unreadable',
 *   importRoots: { world: string, rule: string, start: string } | null,
 * }} StackObservation */

/**
 * @typedef {import('./stack-preflight.mjs').StackPreflightProbes} StackPreflightProbes
 */

/**
 * @typedef {{
 *   command: StackLifecycleCommand,
 *   probes: StackPreflightProbes,
 *   confirmation?: string,
 *   observation: StackObservation,
 * }} StackPlanInput
 */

/**
 * @typedef {{
 *   ok: boolean,
 *   exitCode: number,
 *   commands: string[][],
 *   messages: string[],
 *   urls: [],
 * }} StackPlanResult
 */

const RELEASE_DOWN_ALLOWLIST_COUNT = 11;
const ALLOWED_DOWN_KINDS = new Set([
  'Job',
  'Deployment',
  'Service',
  'HTTPRoute',
]);

/**
 * @param {unknown} entry
 */
function assertDownEntry(entry) {
  if (!entry || typeof entry !== 'object') {
    throw new Error(
      'downAllowlist entry must be an object with namespace, kind, and name',
    );
  }
  const { namespace, kind, name } =
    /** @type {{ namespace?: unknown, kind?: unknown, name?: unknown }} */ (
      entry
    );
  if (typeof namespace !== 'string' || !namespace) {
    throw new Error('downAllowlist entry namespace must be a non-empty string');
  }
  if (typeof name !== 'string' || !name) {
    throw new Error('downAllowlist entry name must be a non-empty string');
  }
  if (typeof kind !== 'string' || !ALLOWED_DOWN_KINDS.has(kind)) {
    throw new Error(`downAllowlist forbids kind ${String(kind)}`);
  }
}

/**
 * @param {unknown} allowlist
 */
export function assertReleaseDownAllowlist(allowlist) {
  if (!Array.isArray(allowlist)) {
    throw new Error('downAllowlist must be an array');
  }
  if (allowlist.length !== RELEASE_DOWN_ALLOWLIST_COUNT) {
    throw new Error(
      `downAllowlist must contain exactly ${RELEASE_DOWN_ALLOWLIST_COUNT} entries, got ${allowlist.length}`,
    );
  }
  allowlist.forEach(assertDownEntry);
}

function loadOwnedResources() {
  const owned = JSON.parse(readFileSync(OWNED_RESOURCES_PATH, 'utf8'));
  assertReleaseDownAllowlist(owned.downAllowlist);
  return owned;
}

/**
 * @param {StackPlanInput} input
 * @returns {StackPlanResult}
 */
export function buildStackPlan(input) {
  const urls = /** @type {[]} */ ([]);
  if (input.command === 'up' || input.command === 'reset') {
    return {
      ok: false,
      exitCode: 2,
      commands: [],
      messages: [
        `Refusing stack ${input.command}: the legacy release stack is retired; use docs/runbooks/release/deploy.md.`,
      ],
      urls,
    };
  }
  if (input.command !== 'down') {
    return {
      ok: false,
      exitCode: 2,
      commands: [],
      messages: [`Unknown stack lifecycle command: ${String(input.command)}.`],
      urls,
    };
  }
  const owned = loadOwnedResources();
  const preflight = runStackPreflight(input.probes);

  if (!preflight.ok) {
    return {
      ok: false,
      exitCode: 1,
      commands: [],
      messages: preflight.refusals.map((r) => r.message),
      urls,
    };
  }

  const commands = owned.downAllowlist.map((entry) => [
    'kubectl',
    '--context',
    CONTEXT_NAME,
    '-n',
    entry.namespace,
    'delete',
    entry.kind,
    entry.name,
    '--ignore-not-found=true',
  ]);
  return { ok: true, exitCode: 0, commands, messages: [], urls };
}
