import assert from 'node:assert/strict';
import test from 'node:test';
import { renderWorkloadDocuments } from '../render.mjs';
import { deriveDevWorkloadBindings } from './helpers/dev-bindings.mjs';
import { renderD08FixtureDocuments } from '../../../tools/dev-environments/src/rendering/d08-fixture-render.mjs';
import {
  D08_API_ENV,
  D08_LAUNCH_ANNOTATION,
  D08_NAMESPACE_ENV,
  D08_PORT_ENV,
  D08_WEB_ENV,
} from '../../../tools/dev-environments/src/domain/d08-fixture.mjs';

const RESERVED = [D08_API_ENV, D08_WEB_ENV, D08_NAMESPACE_ENV, D08_PORT_ENV];
const SLOT = 'dev-1';
const GAME_PORT = 3100;
const ALPHA = 'alpha-account-secret';
const BETA = 'beta-account-secret';
const LAUNCH = '11111111-1111-4111-8111-111111111111';
const NS_UID = '22222222-2222-4222-8222-222222222222';

function developmentDocuments() {
  const { bindings } = deriveDevWorkloadBindings(SLOT, GAME_PORT);
  return renderWorkloadDocuments({
    profile: 'development',
    section: 'all',
    bindings,
  });
}

function handoff(over = {}) {
  return {
    version: 1,
    launchId: LAUNCH,
    slotId: SLOT,
    namespace: 'offscreen-dev-1',
    namespaceUid: NS_UID,
    checkoutPath: '/canonical/checkout',
    gamePort: GAME_PORT,
    tiltPort: 14001,
    alphaAccountId: ALPHA,
    betaAccountId: BETA,
    ...over,
  };
}

const deployment = (docs, name) =>
  docs.find((d) => d.kind === 'Deployment' && d.metadata.name === name);
const clone = (v) => JSON.parse(JSON.stringify(v));

test('real Helm development graph is unchanged by cold-zero except API/web replicas', () => {
  const base = developmentDocuments();
  const before = clone(base);
  const cold = renderD08FixtureDocuments(base, null, 'cold-zero');
  assert.deepEqual(base, before, 'input graph is never mutated');
  assert.equal(cold.length, before.length, 'no extra resources');
  assert.equal(deployment(cold, 'game-api').spec.replicas, 0);
  assert.equal(deployment(cold, 'game-web').spec.replicas, 0);
  // Reverting only those two replica counts reproduces the baseline exactly.
  const reverted = clone(cold);
  deployment(reverted, 'game-api').spec.replicas = deployment(
    before,
    'game-api',
  ).spec.replicas;
  deployment(reverted, 'game-web').spec.replicas = deployment(
    before,
    'game-web',
  ).spec.replicas;
  assert.deepEqual(reverted, before);
  // Other roles preserved byte-for-byte.
  for (const name of [
    'game-authority',
    'game-control',
    'game-executor',
    'game-relay',
  ]) {
    assert.deepEqual(deployment(cold, name), deployment(before, name), name);
  }
  assert.equal(JSON.stringify(cold).includes(ALPHA), false);
  assert.equal(
    RESERVED.some((n) => JSON.stringify(cold).includes(n)),
    false,
  );
  assert.equal(JSON.stringify(cold).includes(D08_LAUNCH_ANNOTATION), false);
});

test('enabled render adds exactly the closed env and launch annotation; web carries no account IDs', () => {
  const base = developmentDocuments();
  const before = clone(base);
  const out = renderD08FixtureDocuments(base, handoff(), 'enabled');
  assert.deepEqual(base, before);
  assert.equal(out.length, before.length, 'no extra resources');

  const api = deployment(out, 'game-api');
  const web = deployment(out, 'game-web');
  const apiEnv = api.spec.template.spec.containers[0].env;
  const webEnv = web.spec.template.spec.containers[0].env;
  const apiBase = deployment(before, 'game-api').spec.template.spec
    .containers[0].env;
  const webBase = deployment(before, 'game-web').spec.template.spec
    .containers[0].env;

  assert.deepEqual(apiEnv.slice(0, apiBase.length), apiBase);
  assert.deepEqual(apiEnv.slice(apiBase.length), [
    {
      name: D08_API_ENV,
      value: JSON.stringify({
        version: 1,
        slotId: SLOT,
        alphaAccountId: ALPHA,
        betaAccountId: BETA,
      }),
    },
    {
      name: D08_NAMESPACE_ENV,
      valueFrom: {
        fieldRef: { apiVersion: 'v1', fieldPath: 'metadata.namespace' },
      },
    },
    { name: D08_PORT_ENV, value: String(GAME_PORT) },
  ]);
  assert.deepEqual(webEnv.slice(0, webBase.length), webBase);
  assert.deepEqual(webEnv.slice(webBase.length), [
    { name: D08_WEB_ENV, value: JSON.stringify({ version: 1, slotId: SLOT }) },
  ]);

  // Same launch annotation on both Pod templates; replicas stay canonical.
  for (const doc of [api, web]) {
    assert.equal(
      doc.spec.template.metadata.annotations[D08_LAUNCH_ANNOTATION],
      LAUNCH,
    );
  }
  assert.equal(api.spec.replicas, deployment(before, 'game-api').spec.replicas);
  assert.equal(web.spec.replicas, deployment(before, 'game-web').spec.replicas);

  // No account IDs or API fixture env leak into web or any other document.
  assert.equal(JSON.stringify(web).includes(ALPHA), false);
  assert.equal(JSON.stringify(web).includes(BETA), false);
  assert.equal(JSON.stringify(web).includes(D08_API_ENV), false);
  for (const doc of out) {
    if (doc === api) continue;
    assert.equal(JSON.stringify(doc).includes(ALPHA), false, doc.metadata.name);
    assert.equal(JSON.stringify(doc).includes(BETA), false, doc.metadata.name);
  }

  // Removing the allowed delta reproduces the baseline; others untouched.
  const reverted = clone(out);
  const ra = deployment(reverted, 'game-api');
  const rw = deployment(reverted, 'game-web');
  ra.spec.template.spec.containers[0].env.splice(-3, 3);
  rw.spec.template.spec.containers[0].env.splice(-1, 1);
  for (const doc of [ra, rw])
    delete doc.spec.template.metadata.annotations[D08_LAUNCH_ANNOTATION];
  for (const doc of [ra, rw]) {
    if (Object.keys(doc.spec.template.metadata.annotations ?? {}).length === 0)
      delete doc.spec.template.metadata.annotations;
  }
  assert.deepEqual(reverted, before);
});

test('wrong slot, namespace-mismatched or malformed handoff and mode refuse with static error', () => {
  const base = developmentDocuments();
  const cases = [
    () =>
      renderD08FixtureDocuments(
        base,
        handoff({ slotId: 'dev-2', namespace: 'offscreen-dev-2' }),
        'enabled',
      ),
    () =>
      renderD08FixtureDocuments(
        base,
        handoff({ namespace: 'offscreen-dev-2' }),
        'enabled',
      ),
    () =>
      renderD08FixtureDocuments(
        base,
        handoff({ alphaAccountId: BETA }),
        'enabled',
      ),
    () =>
      renderD08FixtureDocuments(base, { ...handoff(), extra: 1 }, 'enabled'),
    () => renderD08FixtureDocuments(base, null, 'enabled'),
    () => renderD08FixtureDocuments(base, handoff(), 'cold-zero'),
    () => renderD08FixtureDocuments(base, null, 'bogus'),
  ];
  for (const run of cases) {
    assert.throws(run, (e) => {
      assert.equal(e.code, 'd08-render');
      assert.equal(e.message, 'D08 fixture render refused');
      assert.equal(e.message.includes(ALPHA), false);
      return true;
    });
  }
});

test('preexisting reserved env, annotation or duplicate role refuses', () => {
  const mutations = [
    (docs) =>
      deployment(docs, 'game-api').spec.template.spec.containers[0].env.push({
        name: D08_API_ENV,
        value: 'ambient',
      }),
    (docs) =>
      deployment(docs, 'game-web').spec.template.spec.containers[0].env.push({
        name: D08_WEB_ENV,
        value: 'ambient',
      }),
    (docs) => {
      const t = deployment(docs, 'game-web').spec.template;
      t.metadata.annotations = {
        ...(t.metadata.annotations ?? {}),
        [D08_LAUNCH_ANNOTATION]: LAUNCH,
      };
    },
    (docs) => docs.push(clone(deployment(docs, 'game-api'))),
    (docs) => (deployment(docs, 'game-api').spec.replicas = 0),
  ];
  for (const mutate of mutations) {
    const docs = developmentDocuments();
    mutate(docs);
    assert.throws(() => renderD08FixtureDocuments(docs, handoff(), 'enabled'), {
      code: 'd08-render',
    });
    assert.throws(() => renderD08FixtureDocuments(docs, null, 'cold-zero'), {
      code: 'd08-render',
    });
  }
});

test('release render is untouched and cannot be enabled by the D08 transform', () => {
  const release = renderWorkloadDocuments({
    profile: 'release',
    section: 'all',
  });
  const text = JSON.stringify(release);
  for (const name of [...RESERVED, D08_LAUNCH_ANNOTATION]) {
    assert.equal(text.includes(name), false, name);
  }
  const before = clone(release);
  assert.throws(
    () => renderD08FixtureDocuments(release, handoff(), 'enabled'),
    { code: 'd08-render' },
  );
  assert.throws(() => renderD08FixtureDocuments(release, null, 'cold-zero'), {
    code: 'd08-render',
  });
  assert.deepEqual(release, before);
});
