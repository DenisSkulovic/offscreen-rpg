// Specification tests of release observability: platform/observability/REQUIREMENTS.md (OBR).
import assert from 'node:assert/strict';
import test from 'node:test';

import { NOT_BUILT, ofRelease, render } from '../../../tests/render.mjs';

// Every environment renders the same charts (KUB-2); the Kind environment is the one always present.
const environment = 'kind';
const collectorConfig = (values) =>
  JSON.stringify(
    ofRelease(render(environment, values), 'otel-collector').filter(
      (d) => d.kind === 'ConfigMap',
    ),
  );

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
  'OBR-3 export goes in the cluster, outside it or both',
  NOT_BUILT('OBR-3'),
  () => {
    const external = collectorConfig({
      'telemetry.external.endpoint': 'https://otlp.spec.example',
    });
    assert.match(external, /otlp\.spec\.example/);
    const none = render(environment, { 'telemetry.inCluster': false });
    assert.equal(ofRelease(none, 'prometheus').length, 0);
  },
);

test(
  'OBR-4 backends store on volumes with retention from values',
  NOT_BUILT('OBR-4'),
  () => {
    const text = JSON.stringify(
      render(environment, { 'telemetry.retention.metrics': '11d' }),
    );
    assert.match(text, /11d/);
  },
);

test(
  'OBR-5 Grafana dashboards and data sources come from the repository',
  NOT_BUILT('OBR-5'),
  () => {
    const maps = ofRelease(render(environment), 'grafana').filter(
      (d) => d.kind === 'ConfigMap',
    );
    assert.ok(maps.some((m) => m.metadata.labels?.grafana_dashboard));
    assert.ok(maps.some((m) => JSON.stringify(m).includes('datasources')));
  },
);

test(
  'OBR-6 Grafana and the backends are cluster-internal',
  NOT_BUILT('OBR-6'),
  () => {
    for (const release of ['grafana', 'prometheus', 'loki', 'tempo']) {
      for (const s of ofRelease(render(environment), release).filter(
        (d) => d.kind === 'Service',
      )) {
        assert.equal(
          s.spec.type ?? 'ClusterIP',
          'ClusterIP',
          `${release} ${s.metadata.name}`,
        );
      }
    }
  },
);

test('OBR-8 only the log collector uses host paths', NOT_BUILT('OBR-8'), () => {
  const docs = render(environment);
  const withHostPath = docs.filter((d) =>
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
