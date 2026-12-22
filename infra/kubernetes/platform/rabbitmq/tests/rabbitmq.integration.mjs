// Specification tests of the RabbitMQ platform: platform/rabbitmq/REQUIREMENTS.md (MQ).
import assert from 'node:assert/strict';
import test from 'node:test';

import { NOT_BUILT, ofRelease, render } from '../../../tests/render.mjs';

// Every environment renders the same charts (KUB-2); the Kind environment is the one always present.
const environment = 'kind';
const enabled = { 'services.rabbitmq.mode': 'in-cluster' };

test(
  'MQ-1 the operator and one broker cluster with replicas from values and storage',
  NOT_BUILT('MQ-1'),
  () => {
    const docs = render(environment, { ...enabled, 'rabbitmq.replicas': 3 });
    assert.ok(
      ofRelease(docs, 'rabbitmq-operator').some((d) => d.kind === 'Deployment'),
    );
    const clusters = ofRelease(docs, 'rabbitmq').filter(
      (d) => d.kind === 'RabbitmqCluster',
    );
    assert.equal(clusters.length, 1);
    assert.equal(clusters[0].spec.replicas, 3);
    assert.ok(clusters[0].spec.persistence?.storage);
  },
);

test(
  'MQ-2 no application receives the administrative credential',
  NOT_BUILT('MQ-2'),
  () => {
    const docs = render(environment, enabled);
    const apps = ofRelease(docs, 'storyhand').filter((d) => d.spec?.template);
    assert.doesNotMatch(JSON.stringify(apps), /rabbitmq-default-user/);
  },
);

test(
  'MQ-4 the broker and its management interface stay inside the cluster',
  NOT_BUILT('MQ-4'),
  () => {
    const [cluster] = ofRelease(
      render(environment, enabled),
      'rabbitmq',
    ).filter((d) => d.kind === 'RabbitmqCluster');
    assert.equal(cluster.spec.service?.type ?? 'ClusterIP', 'ClusterIP');
  },
);

test(
  'MQ-5 the release test publishes and consumes a message',
  NOT_BUILT('MQ-5'),
  () => {
    const docs = ofRelease(render(environment, enabled), 'rabbitmq');
    assert.ok(
      docs.some((d) => d.metadata?.annotations?.['helm.sh/hook'] === 'test'),
    );
  },
);
