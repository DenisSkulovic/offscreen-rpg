// Specification tests of release observability: platform/observability/REQUIREMENTS.md (OBR).
import assert from 'node:assert/strict';
import test from 'node:test';

import { NOT_BUILT, ofRelease, render } from '../../../tests/render.mjs';

// Every environment renders the same charts (KUB-2); the Kind environment is the one always present.
const environment = 'kind';
const collectors = (values) =>
  ['otel-collector', 'otel-collector-logs'].flatMap((r) =>
    ofRelease(render(environment, values), r),
  );
const collectorConfig = (values) =>
  JSON.stringify(collectors(values).filter((d) => d.kind === 'ConfigMap'));

test('OBR-1 one Collector receives OTLP', NOT_BUILT('OBR-1'), () => {
  assert.match(collectorConfig(), /otlp/);
});

test(
  'OBR-2 the Collector gathers cluster state, kubelet metrics and container logs',
  NOT_BUILT('OBR-2'),
  () => {
    const text = collectorConfig();
    assert.match(text, /k8s_cluster/);
    assert.match(text, /kubeletstats/);
    assert.match(text, /filelog/);
  },
);

test(
  'OBR-3 every signal goes to the endpoint in values; nothing in the cluster stores telemetry',
  NOT_BUILT('OBR-3'),
  () => {
    assert.match(
      collectorConfig({ 'telemetry.endpoint': 'https://otlp.spec.example' }),
      /otlp\.spec\.example/,
    );
    const docs = render(environment);
    for (const release of ['prometheus', 'loki', 'tempo', 'grafana']) {
      assert.equal(ofRelease(docs, release).length, 0, release);
    }
  },
);

test(
  'OBR-4 signals carry the environment name from values',
  NOT_BUILT('OBR-4'),
  () => {
    const text = collectorConfig({ 'environment.name': 'spec-env' });
    assert.match(text, /deployment\.environment\.name/);
    assert.match(text, /spec-env/);
  },
);

test('OBR-5 export uses a bounded in-memory queue', NOT_BUILT('OBR-5'), () => {
  const text = collectorConfig();
  assert.match(text, /sending_queue/);
  assert.match(text, /queue_size/);
  assert.doesNotMatch(text, /file_storage/);
});

test('OBR-6 only the log collector uses host paths', NOT_BUILT('OBR-6'), () => {
  const withHostPath = render(environment).filter((d) =>
    d.spec?.template?.spec?.volumes?.some((v) => v.hostPath),
  );
  assert.ok(
    withHostPath.every(
      (d) =>
        d.metadata.labels?.['app.kubernetes.io/instance'] ===
        'otel-collector-logs',
    ),
  );
});
