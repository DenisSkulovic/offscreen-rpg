import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseAllDocuments } from 'yaml';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const chart = join(root, 'chart');
const profile = join(root, 'profiles/release.yaml');
const hasHelm = spawnSync('helm', ['version', '--short']).status === 0;
const skip = hasHelm ? false : 'helm is not installed (NOT RUN)';

const FIXTURE = [
  '--set-string',
  'images.web=offscreen-web:fixture',
  '--set-string',
  'images.api=offscreen-api:fixture',
  '--set-string',
  'appOrigin=http://127.0.0.1:3000',
];

function helm(verb, extra = []) {
  const args =
    verb === 'lint'
      ? ['lint', chart]
      : ['template', 'offscreen-app', chart, '--namespace', 'lab-edge'];
  return spawnSync('helm', [...args, '-f', profile, ...extra], {
    encoding: 'utf8',
  });
}

function render(extra = FIXTURE) {
  const result = helm('template', extra);
  assert.equal(result.status, 0, result.stderr);
  return parseAllDocuments(result.stdout)
    .map((d) => d.toJS())
    .filter(Boolean);
}

const byKind = (docs, kind, name) =>
  docs.find((d) => d.kind === kind && d.metadata.name === name);
const envOf = (deployment) =>
  Object.fromEntries(
    deployment.spec.template.spec.containers[0].env.map((e) => [e.name, e]),
  );

test('helm lint passes', { skip }, () => {
  const result = helm('lint', FIXTURE);
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test(
  'default release renders exactly Web, API, their Services and the route',
  { skip },
  () => {
    const docs = render();
    assert.deepEqual(docs.map((d) => `${d.kind}/${d.metadata.name}`).sort(), [
      'Deployment/game-api',
      'Deployment/game-web',
      'HTTPRoute/game-edge',
      'Service/game-api',
      'Service/game-web',
    ]);
    assert.ok(
      docs.every((d) => d.metadata.namespace === undefined),
      'namespace comes from helm, not the chart',
    );
  },
);

test('images are used verbatim, never pulled, never latest', { skip }, () => {
  const docs = render();
  for (const [name, image] of [
    ['game-web', 'offscreen-web:fixture'],
    ['game-api', 'offscreen-api:fixture'],
  ]) {
    const pod = byKind(docs, 'Deployment', name).spec.template.spec;
    assert.equal(pod.containers[0].image, image);
    assert.equal(pod.containers[0].imagePullPolicy, 'Never');
    assert.equal(pod.automountServiceAccountToken, false);
    assert.equal(pod.enableServiceLinks, false);
    assert.equal(pod.securityContext.runAsNonRoot, true);
    assert.equal(pod.securityContext.seccompProfile.type, 'RuntimeDefault');
    const sc = pod.containers[0].securityContext;
    assert.equal(sc.allowPrivilegeEscalation, false);
    assert.deepEqual(sc.capabilities.drop, ['ALL']);
  }
  assert.equal(
    byKind(docs, 'Deployment', 'game-web').spec.template.spec.securityContext
      .runAsUser,
    1001,
  );
  assert.equal(
    byKind(docs, 'Deployment', 'game-api').spec.template.spec.securityContext
      .runAsUser,
    1000,
  );
});

test(
  'Web gets the API binding only; API gets runtime DB and auth only',
  { skip },
  () => {
    const docs = render();
    const web = envOf(byKind(docs, 'Deployment', 'game-web'));
    assert.deepEqual(Object.keys(web).sort(), [
      'API_INTERNAL_URL',
      'HOSTNAME',
      'NODE_ENV',
      'PORT',
    ]);
    assert.equal(web.API_INTERNAL_URL.value, 'http://game-api:3001');

    const api = envOf(byKind(docs, 'Deployment', 'game-api'));
    assert.deepEqual(Object.keys(api).sort(), [
      'API_HOST',
      'API_PORT',
      'API_TRUSTED_PROXY_HOPS',
      'APP_ORIGIN',
      'BETTER_AUTH_COOKIE_PREFIX',
      'BETTER_AUTH_SECRET',
      'DATABASE_URL',
      'DB_POOL_MAX',
      'GITHUB_CLIENT_ID',
      'GITHUB_CLIENT_SECRET',
      'NODE_ENV',
    ]);
    assert.deepEqual(api.DATABASE_URL.valueFrom.secretKeyRef, {
      name: 'game-db-runtime',
      key: 'uri',
    });
    assert.equal(
      api.BETTER_AUTH_SECRET.valueFrom.secretKeyRef.name,
      'game-authn',
    );
    assert.equal(api.APP_ORIGIN.value, 'http://127.0.0.1:3000');
    assert.ok(
      !JSON.stringify(docs).includes('game-db-migrate'),
      'no migrator credential in the release',
    );
  },
);

test('route forwards /api and / without rewrite or filters', { skip }, () => {
  const route = byKind(render(), 'HTTPRoute', 'game-edge');
  assert.deepEqual(route.spec.parentRefs, [
    { name: 'lab-edge', sectionName: 'web' },
  ]);
  assert.deepEqual(
    route.spec.rules.map((r) => [
      r.matches[0].path.value,
      r.backendRefs[0].name,
      r.backendRefs[0].port,
      r.filters,
    ]),
    [
      ['/api', 'game-api', 3001, undefined],
      ['/', 'game-web', 3000, undefined],
    ],
  );
});

test(
  'migration Job is absent by default and is a single no-retry Job on request',
  { skip },
  () => {
    assert.equal(byKind(render(), 'Job', 'game-migrate-a1'), undefined);
    const docs = render([
      ...FIXTURE,
      '--set',
      'migration.enabled=true',
      '--set-string',
      'migration.attempt=a1',
    ]);
    const jobs = docs.filter((d) => d.kind === 'Job');
    assert.equal(jobs.length, 1);
    const [job] = jobs;
    assert.equal(job.metadata.name, 'game-migrate-a1');
    assert.equal(job.spec.backoffLimit, 0);
    assert.equal(job.spec.activeDeadlineSeconds, 300);
    assert.equal(job.spec.ttlSecondsAfterFinished, undefined);
    const pod = job.spec.template.spec;
    assert.equal(pod.restartPolicy, 'Never');
    const [container] = pod.containers;
    assert.equal(container.image, 'offscreen-api:fixture');
    assert.deepEqual(container.command, [
      'node',
      'packages/foundation/db/dist/src/migrations/cli.js',
    ]);
    const env = envOf(job);
    assert.deepEqual(Object.keys(env).sort(), [
      'DATABASE_URL',
      'DB_MIGRATE_EXPECTED_DATABASE',
      'DB_MIGRATE_EXPECTED_ROLE',
    ]);
    assert.deepEqual(env.DATABASE_URL.valueFrom.secretKeyRef, {
      name: 'game-db-migrate',
      key: 'uri',
    });
    assert.equal(env.DB_MIGRATE_EXPECTED_DATABASE.value, 'lab');
    assert.equal(env.DB_MIGRATE_EXPECTED_ROLE.value, 'game_migrate');
  },
);

test('required values and a bad attempt are refused', { skip }, () => {
  assert.notEqual(
    helm('template', [
      '--set-string',
      'images.api=x:1',
      '--set-string',
      'appOrigin=http://127.0.0.1:3000',
    ]).status,
    0,
  );
  assert.notEqual(
    helm('template', [
      '--set-string',
      'images.web=x:1',
      '--set-string',
      'images.api=x:1',
    ]).status,
    0,
  );
  for (const attempt of ['', 'Bad', '-a', 'a-', 'a'.repeat(41), 'a_b']) {
    const result = helm('template', [
      ...FIXTURE,
      '--set',
      'migration.enabled=true',
      '--set-string',
      `migration.attempt=${attempt}`,
    ]);
    assert.notEqual(result.status, 0, `attempt ${JSON.stringify(attempt)}`);
  }
});
