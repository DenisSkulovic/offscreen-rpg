// Specification tests of the release definition: infra/kubernetes/REQUIREMENTS.md (KUB).
// They render the definition offline with helmfile and inspect the result; no cluster is contacted.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';

import {
  containersOf,
  environments,
  files,
  helmfile,
  helmfileRun,
  id,
  ofRelease,
  podSpecs,
  releases,
  render,
  root,
} from './render.mjs';

test('KUB-1 shared source names no cluster, context, host address or provider', () => {
  const forbidden = [
    /\bkind-[a-z]/i,
    /127\.0\.0\.1|localhost/,
    /local-path/,
    /amazonaws\.com|\beks\b/i,
    /imagePullPolicy:\s*Never/,
  ];
  for (const path of files(root)) {
    if (!/\.(ya?ml|tpl|gotmpl)$/.test(path)) continue;
    const text = readFileSync(path, 'utf8');
    for (const pattern of forbidden) {
      assert.doesNotMatch(
        text,
        pattern,
        `${relative(root, path)} matches ${pattern}`,
      );
    }
  }
});

test('KUB-3 KUB-4 each backing service is in-cluster, external or disabled per environment', () => {
  for (const environment of environments()) {
    const disabled = releases(environment, {
      'services.redis.mode': 'disabled',
    });
    assert.ok(
      disabled
        .filter((r) => r.labels?.includes('service:redis'))
        .every((r) => r.enabled === false),
      `${environment}: a disabled service has no enabled release`,
    );
  }
});

test('KUB-4 the applications receive the same keys for an in-cluster or external store', () => {
  const keysOf = (docs) => {
    const api = docs.find(
      (d) => d.kind === 'Deployment' && d.metadata.name === 'api',
    );
    return api.spec.template.spec.containers[0].env.map((e) => e.name).sort();
  };
  for (const environment of environments()) {
    const inCluster = render(environment, {
      'services.postgres.mode': 'in-cluster',
    });
    const external = render(environment, {
      'services.postgres.mode': 'external',
      'services.postgres.external.secretName': 'postgres-app',
    });
    assert.deepEqual(keysOf(external), keysOf(inCluster));
  }
});

test('KUB-5 an application without its backing service refuses to render, naming the service', () => {
  const [environment] = environments();
  const result = helmfileRun(environment, ['template', '--skip-deps'], {
    'services.postgres.mode': 'disabled',
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /postgres/i);
});

test('KUB-6 every chart declares the Kubernetes versions it supports', () => {
  const charts = [...files(root)].filter((p) => p.endsWith('Chart.yaml'));
  assert.ok(charts.length > 0, 'the definition has local charts');
  for (const path of charts) {
    assert.ok(
      parse(readFileSync(path, 'utf8')).kubeVersion,
      `${relative(root, path)} has kubeVersion`,
    );
  }
});

test('KUB-7 volumes use the named StorageClass, or the default when none is named', () => {
  const claimsOf = (docs) => [
    ...docs
      .filter((d) => d.kind === 'PersistentVolumeClaim')
      .map((d) => d.spec),
    ...docs.flatMap(
      (d) => d.spec?.volumeClaimTemplates?.map((t) => t.spec) ?? [],
    ),
    ...docs
      .filter((d) => d.kind === 'Cluster' && d.spec?.storage)
      .map((d) => d.spec.storage),
  ];
  const [environment] = environments();
  const named = claimsOf(
    render(environment, { storageClass: 'spec-test-class' }),
  );
  assert.ok(named.length > 0, 'the composition has persistent volumes');
  for (const claim of named)
    assert.equal(
      claim.storageClassName ?? claim.storageClass,
      'spec-test-class',
    );
  for (const claim of claimsOf(render(environment, { storageClass: '' }))) {
    assert.equal(claim.storageClassName ?? claim.storageClass, undefined);
  }
});

test('KUB-8 Gateway API CRDs are installed unless the cluster provides them', () => {
  const [environment] = environments();
  const crds = (values) =>
    render(environment, values).filter(
      (d) =>
        d.kind === 'CustomResourceDefinition' &&
        d.spec.group === 'gateway.networking.k8s.io',
    );
  assert.ok(crds({ 'gatewayApi.provided': false }).length > 0);
  assert.equal(crds({ 'gatewayApi.provided': true }).length, 0);
});

test('KUB-9 every image is referenced by digest and pulled from a registry', () => {
  for (const environment of environments()) {
    for (const { doc, pod } of podSpecs(render(environment))) {
      for (const c of containersOf(pod)) {
        assert.match(
          c.image,
          /^[^/]+\/.+@sha256:[0-9a-f]{64}$/,
          `${id(doc)} ${c.name}`,
        );
        assert.notEqual(c.imagePullPolicy, 'Never', `${id(doc)} ${c.name}`);
      }
    }
  }
});

test('KUB-10 the Gateway exposure is a value', () => {
  const [environment] = environments();
  for (const type of ['ClusterIP', 'NodePort', 'LoadBalancer']) {
    const services = ofRelease(
      render(environment, { 'gateway.service.type': type }),
      'traefik',
    ).filter((d) => d.kind === 'Service');
    assert.ok(services.length > 0);
    for (const s of services) assert.equal(s.spec.type, type);
  }
});

test(
  'KUB-29 an environment is accepted only on a demonstrated participant journey',
  { todo: 'KUB-29 (not built)' },
  () => {
    const scripts = JSON.parse(
      readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
    ).scripts;
    assert.ok(scripts['release:accept'], 'no release acceptance command');
  },
);

test('KUB-20 volume claims and database clusters are kept when their release is removed', () => {
  for (const environment of environments()) {
    const durable = render(environment).filter(
      (d) =>
        d.kind === 'PersistentVolumeClaim' ||
        (d.kind === 'Cluster' &&
          d.apiVersion?.startsWith('postgresql.cnpg.io')),
    );
    assert.ok(durable.length > 0);
    for (const d of durable) {
      assert.equal(
        d.metadata.annotations?.['helm.sh/resource-policy'],
        'keep',
        id(d),
      );
    }
  }
});

test('KUB-22 every namespace enforces the restricted Pod Security Standard', () => {
  for (const environment of environments()) {
    const namespaces = render(environment).filter(
      (d) => d.kind === 'Namespace',
    );
    assert.ok(namespaces.length > 0, 'the definition renders its namespaces');
    for (const ns of namespaces) {
      assert.equal(
        ns.metadata.labels?.['pod-security.kubernetes.io/enforce'],
        'restricted',
        id(ns),
      );
    }
  }
});

test('KUB-23 every container declares CPU and memory requests and a memory limit', () => {
  for (const environment of environments()) {
    for (const { doc, pod } of podSpecs(render(environment))) {
      for (const c of pod.containers) {
        const where = `${id(doc)} ${c.name}`;
        assert.ok(c.resources?.requests?.cpu, `${where} cpu request`);
        assert.ok(c.resources?.requests?.memory, `${where} memory request`);
        assert.ok(c.resources?.limits?.memory, `${where} memory limit`);
      }
    }
  }
});

test('KUB-24 every container behind a Service has a readiness probe', () => {
  for (const environment of environments()) {
    const docs = render(environment);
    const selectors = docs
      .filter((d) => d.kind === 'Service' && d.spec.selector)
      .map((d) => ({
        namespace: d.metadata.namespace,
        selector: d.spec.selector,
      }));
    for (const { doc, pod } of podSpecs(docs)) {
      const labels = doc.spec.template.metadata.labels ?? {};
      const served = selectors.some(
        (s) =>
          (s.namespace ?? doc.metadata.namespace) === doc.metadata.namespace &&
          Object.entries(s.selector).every(([k, v]) => labels[k] === v),
      );
      if (!served) continue;
      for (const c of pod.containers) {
        assert.ok(c.readinessProbe, `${id(doc)} ${c.name} readiness probe`);
      }
    }
  }
});

test('KUB-25 every namespace denies ingress by default', () => {
  for (const environment of environments()) {
    const docs = render(environment);
    for (const ns of docs.filter((d) => d.kind === 'Namespace')) {
      const denyAll = docs.find(
        (d) =>
          d.kind === 'NetworkPolicy' &&
          d.metadata.namespace === ns.metadata.name &&
          Object.keys(d.spec.podSelector ?? {}).length === 0 &&
          d.spec.policyTypes?.includes('Ingress') &&
          !d.spec.ingress?.length,
      );
      assert.ok(
        denyAll,
        `${ns.metadata.name} has a default-deny ingress policy`,
      );
    }
  }
});

test('KUB-26 every workload with more than one replica has a PodDisruptionBudget', () => {
  for (const environment of environments()) {
    const docs = render(environment, { 'replicas.default': 2 });
    const budgets = docs.filter((d) => d.kind === 'PodDisruptionBudget');
    for (const d of docs.filter(
      (x) =>
        (x.kind === 'Deployment' || x.kind === 'StatefulSet') &&
        x.spec.replicas > 1,
    )) {
      const labels = d.spec.template.metadata.labels;
      const covered = budgets.some(
        (b) =>
          b.metadata.namespace === d.metadata.namespace &&
          Object.entries(b.spec.selector.matchLabels ?? {}).every(
            ([k, v]) => labels[k] === v,
          ),
      );
      assert.ok(covered, id(d));
    }
  }
});

test('the definition exists', () => {
  assert.ok(existsSync(helmfile));
  assert.ok(environments().length > 0);
});
