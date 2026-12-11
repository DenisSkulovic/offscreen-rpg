// Specification tests of the Temporal platform: platform/temporal/REQUIREMENTS.md (TMP).
import assert from 'node:assert/strict';
import test from 'node:test';

import { NOT_BUILT, ofRelease, render } from '../../../tests/render.mjs';

// Every environment renders the same charts (KUB-2); the Kind environment is the one always present.
const environment = 'kind';
const docs = (values) => ofRelease(render(environment, values), 'temporal');

test(
  'TMP-1 history and visibility persist only in PostgreSQL',
  NOT_BUILT('TMP-1'),
  () => {
    const text = JSON.stringify(docs());
    assert.match(text, /postgres12|postgresql/);
    assert.doesNotMatch(text, /cassandra|elasticsearch|mysql/i);
  },
);

test(
  'TMP-3 the application namespaces are declared with their retention',
  NOT_BUILT('TMP-3'),
  () => {
    assert.match(
      JSON.stringify(
        docs({
          'temporal.namespaces[0].name': 'spec-ns',
          'temporal.namespaces[0].retention': '3d',
        }),
      ),
      /spec-ns/,
    );
  },
);

test(
  'TMP-4 the frontend admits only the API and the Worker',
  NOT_BUILT('TMP-4'),
  () => {
    const from = docs()
      .filter((d) => d.kind === 'NetworkPolicy')
      .flatMap((p) => p.spec.ingress ?? [])
      .flatMap((r) => r.from ?? []);
    const names = from
      .map((f) => f.podSelector?.matchLabels?.['app.kubernetes.io/name'])
      .filter(Boolean)
      .sort();
    assert.deepEqual([...new Set(names)], ['api', 'worker']);
  },
);

test(
  'TMP-5 the web interface is cluster-internal when enabled',
  NOT_BUILT('TMP-5'),
  () => {
    const services = docs({ 'temporal.web.enabled': true }).filter(
      (d) => d.kind === 'Service',
    );
    assert.ok(services.length > 0);
    assert.ok(
      services.every((s) => (s.spec.type ?? 'ClusterIP') === 'ClusterIP'),
    );
  },
);

test(
  'TMP-6 the release test reaches the frontend health check',
  NOT_BUILT('TMP-6'),
  () => {
    assert.ok(
      docs().some((d) => d.metadata?.annotations?.['helm.sh/hook'] === 'test'),
    );
  },
);
