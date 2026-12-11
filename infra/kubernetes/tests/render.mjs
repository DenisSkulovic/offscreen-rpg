// Offline rendering of the release definition for the specification tests under infra/kubernetes.
// Nothing here contacts a cluster.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAllDocuments } from 'yaml';

export const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
export const helmfile = join(root, 'helmfile.yaml.gotmpl');
const environmentsDir = join(root, 'environments');
export const NOT_BUILT = (id) => ({ todo: `${id} (not built)` });

export function environments() {
  return readdirSync(environmentsDir)
    .filter((f) => f.endsWith('.yaml') && f !== 'defaults.yaml')
    .map((f) => f.replace(/\.yaml$/, ''));
}

// A release's image digests are passed at apply time; rendering uses fixed fixture digests.
const FIXTURE_DIGEST = `sha256:${'a'.repeat(64)}`;
const FIXTURE = {
  'images.web': FIXTURE_DIGEST,
  'images.api': FIXTURE_DIGEST,
  'images.worker': FIXTURE_DIGEST,
};

export function helmfileRun(environment, args, values = {}) {
  const set = Object.entries({ ...FIXTURE, ...values }).flatMap(([k, v]) => [
    '--state-values-set',
    `${k}=${v}`,
  ]);
  return spawnSync(
    'helmfile',
    ['--file', helmfile, '--environment', environment, ...set, ...args],
    // The rendered CRDs alone exceed the default 1 MiB output buffer.
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  );
}

const rendered = new Map();

export function render(environment, values = {}) {
  const key = JSON.stringify([environment, values]);
  if (!rendered.has(key)) rendered.set(key, renderOnce(environment, values));
  return structuredClone(rendered.get(key));
}

function renderOnce(environment, values) {
  const result = helmfileRun(
    environment,
    ['template', '--include-crds', '--skip-deps'],
    values,
  );
  assert.equal(result.status, 0, result.stderr);
  return parseAllDocuments(result.stdout)
    .map((d) => d.toJS())
    .filter(Boolean);
}

export function releases(environment, values = {}) {
  const result = helmfileRun(environment, ['list', '--output', 'json'], values);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

export function* files(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name !== 'tests' && name !== 'environments') yield* files(path);
    } else yield path;
  }
}

const WORKLOAD_KINDS = new Set(['Deployment', 'StatefulSet', 'DaemonSet']);
export const podSpecs = (docs) =>
  docs
    .filter((d) => WORKLOAD_KINDS.has(d.kind))
    .map((d) => ({ doc: d, pod: d.spec.template.spec }));
export const containersOf = (pod) => [
  ...(pod.containers ?? []),
  ...(pod.initContainers ?? []),
];
export const id = (d) =>
  `${d.kind}/${d.metadata?.namespace ?? ''}/${d.metadata?.name}`;

export const byName = (docs, kind, name) =>
  docs.find((d) => d.kind === kind && d.metadata?.name === name);

// Upstream and local charts label what they render with app.kubernetes.io/instance = the release name.
// A release's objects, by their instance label. Some upstream charts (Traefik) label their
// objects <release>-<namespace>.
export const ofRelease = (docs, release) =>
  docs.filter((d) => {
    const instance =
      d.metadata?.labels?.['app.kubernetes.io/instance'] ??
      d.spec?.template?.metadata?.labels?.['app.kubernetes.io/instance'];
    return (
      instance === release || instance === `${release}-${d.metadata?.namespace}`
    );
  });

// The NetworkPolicies that admit ingress to a release's pods, and the pod labels they admit from.
export const ingressSources = (docs, release) =>
  docs
    .filter(
      (d) =>
        d.kind === 'NetworkPolicy' &&
        d.metadata?.labels?.['app.kubernetes.io/instance'] === release,
    )
    .flatMap((p) => p.spec.ingress ?? [])
    .flatMap((rule) => rule.from ?? []);

export const envNames = (container) =>
  (container.env ?? []).map((e) => e.name).sort();
