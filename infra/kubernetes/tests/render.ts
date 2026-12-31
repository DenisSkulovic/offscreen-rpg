// Offline rendering of the release definition for the specification tests under infra/kubernetes.
// Nothing here contacts a cluster.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { parse, parseAllDocuments } from 'yaml';
import { z } from 'zod';

import {
  CRON_JOB,
  DAEMON_SET,
  DEPLOYMENT,
  JOB,
  objectSchema,
  POD,
  STATEFUL_SET,
  WORKER_DEPLOYMENT,
  type Container,
  type Kind,
  type KubernetesObject,
  type PodSpec,
  type PodTemplate,
  type Typed,
} from './objects.ts';

export const root = join(import.meta.dirname, '..');
type Objects = readonly KubernetesObject[];
/** Values that one rendering sets, by their path in the environment file. */
type Values = Readonly<Record<string, string>>;

/** The environment that is always present; every one renders the same charts (KUB-1). */
const ENVIRONMENT = 'kind';
export const environments = readdirSync(join(root, 'environments'))
  .filter((file) => file.endsWith('.yaml') && file !== 'defaults.yaml')
  .map((file) => file.replace(/\.yaml$/, ''));

// A release's image digests are passed at apply time; rendering uses fixed fixture digests.
const DIGEST = `sha256:${'a'.repeat(64)}`;
const IMAGES = {
  'images.web': DIGEST,
  'images.api': DIGEST,
  'images.worker': DIGEST,
};
/** The Worker needs Temporal and object storage; attach them as external services (KUB-4). */
export const WITH_WORKER = {
  'replicas.worker': '1',
  'services.temporal.mode': 'external',
  'services.temporal.external.address': 'temporal.spec.example:7233',
  'services.temporal.external.historyRetention': '72h',
  'services.objectStorage.mode': 'external',
  'services.objectStorage.external.payloadExpiry': '5d',
};
/** Stripe's settings and the scheduled repair (WL-21). */
export const WITH_BILLING = { 'billing.enabled': 'true' };
/** Backups need an S3 destination, which the Kind environment does not have yet. */
export const WITH_BACKUP = {
  'postgres.backup.enabled': 'true',
  'postgres.backup.destinationPath': 's3://spec-backups/postgres',
};

function helmfile(
  environment: string,
  values: Values,
  command: readonly string[],
) {
  const set = Object.entries({ ...IMAGES, ...values }).flatMap(
    ([path, value]) => ['--state-values-set', `${path}=${value}`],
  );
  return spawnSync(
    'helmfile',
    [
      ...['--file', join(root, 'helmfile.yaml.gotmpl')],
      ...['--environment', environment, ...set],
      ...command,
    ],
    // The rendered CRDs alone exceed the default 1 MiB output buffer.
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  );
}

const TEMPLATE = ['template', '--include-crds', '--skip-deps'];

/** What helmfile answers to a rendering, accepted or refused. */
export function template(environment: string, values: Values = {}) {
  return helmfile(environment, values, TEMPLATE);
}

const releaseSchema = z.object({
  name: z.string(),
  installed: z.boolean().default(true),
  disableValidationOnInstall: z.boolean().default(false),
  atomic: z.boolean().default(false),
  deleteWait: z.boolean().default(false),
  needs: z.array(z.string()).default([]),
  hooks: z
    .array(
      z.object({
        events: z.array(z.string()),
        command: z.string(),
        args: z.array(z.string()),
      }),
    )
    .default([]),
});

/**
 * The releases as Helmfile reads them, with how each is installed; `withOff` also those that the
 * environment does not install.
 */
export function releasesOf(values: Values = {}, { withOff = false } = {}) {
  const { status, stdout, stderr } = helmfile(ENVIRONMENT, values, ['build']);
  assert.equal(status, 0, stderr);
  return z
    .object({ releases: z.array(releaseSchema) })
    .parse(parse(stdout))
    .releases.filter(({ installed }) => withOff || installed);
}

/** One rendering takes over a second, so the cases of a file share those with the same values. */
const rendered = new Map<string, Objects>();

export function render(values: Values = {}, environment = ENVIRONMENT) {
  const key = JSON.stringify([environment, values]);
  const known = rendered.get(key);
  if (known) {
    return known;
  }
  const objects = objectsOf(template(environment, values));
  rendered.set(key, objects);
  return objects;
}

/** Only what these releases install. */
export function renderReleases(names: readonly string[], values: Values = {}) {
  const only = names.flatMap((name) => ['--selector', `name=${name}`]);
  return objectsOf(helmfile(ENVIRONMENT, values, [...only, ...TEMPLATE]));
}

function objectsOf({ status, stdout, stderr }: ReturnType<typeof helmfile>) {
  assert.equal(status, 0, stderr);
  return parseAllDocuments(stdout)
    .map((document) => z.unknown().parse(document.toJS()))
    .filter((document) => document !== null)
    .map((document) => objectSchema.parse(document));
}

export function ofKind<T>(objects: Objects, kind: Kind<T>): Typed<T>[] {
  return objects
    .filter(
      (object) =>
        object.kind === kind.name &&
        (kind.group === undefined ||
          object.apiVersion.startsWith(`${kind.group}/`)),
    )
    .map(({ metadata, spec }) => ({ metadata, spec: kind.spec.parse(spec) }));
}

export function byName<T>(
  objects: Objects,
  kind: Kind<T>,
  name: string,
): Typed<T> {
  const found = ofKind(objects, kind).find(
    (object) => object.metadata.name === name,
  );
  assert.ok(found, `no ${kind.name} ${name}`);
  return found;
}

/**
 * A release's objects, by their instance label, which upstream and local charts set to the release
 * name. Some upstream charts (Traefik) use <release>-<namespace>.
 */
export function ofRelease(
  objects: Objects,
  release: string,
): KubernetesObject[] {
  return objects.filter(({ metadata }) =>
    [release, `${release}-${metadata.namespace ?? ''}`].includes(
      metadata.labels['app.kubernetes.io/instance'] ?? '',
    ),
  );
}

/** The Pod that a workload, a Job or a release test starts, with that object's name. */
export interface NamedPod {
  readonly owner: string;
  readonly namespace: string | undefined;
  readonly labels: Readonly<Record<string, string>>;
  readonly pod: PodSpec;
}
export function podsOf(objects: Objects): NamedPod[] {
  const templated = [
    ...[DEPLOYMENT, STATEFUL_SET, DAEMON_SET, JOB],
    WORKER_DEPLOYMENT,
  ].flatMap((kind) =>
    ofKind<{ template: PodTemplate }>(objects, kind).map(
      ({ metadata, spec }) => ({
        kind: kind.name,
        metadata,
        template: spec.template,
      }),
    ),
  );
  const scheduled = ofKind(objects, CRON_JOB).map(({ metadata, spec }) => ({
    kind: CRON_JOB.name,
    metadata,
    template: spec.jobTemplate.spec.template,
  }));
  const single = ofKind(objects, POD).map(({ metadata, spec }) => ({
    kind: POD.name,
    metadata,
    template: { metadata, spec },
  }));
  return [...templated, ...scheduled, ...single].map(
    ({ kind, metadata, template: { metadata: own, spec } }) => ({
      owner: `${kind}/${metadata.name}`,
      namespace: metadata.namespace,
      labels: own.labels,
      pod: spec,
    }),
  );
}
export const containersOf = (pod: PodSpec): Container[] => [
  ...pod.containers,
  ...pod.initContainers,
];

/** The one container of an application's Deployment, or of the Worker's. */
export function applicationOf(objects: Objects, name: string) {
  const found = podsOf(objects).find(({ owner }) =>
    [`Deployment/${name}`, `WorkerDeployment/${name}`].includes(owner),
  );
  assert.ok(found, `no application ${name}`);
  const { pod } = found;
  const [container] = pod.containers;
  assert.ok(container && pod.containers.length === 1, name);
  const env = new Map(container.env.map((entry) => [entry.name, entry.value]));
  return { pod, container, env };
}
