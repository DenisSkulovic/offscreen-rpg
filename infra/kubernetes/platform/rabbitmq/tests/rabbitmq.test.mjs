// Specification tests of the RabbitMQ platform: platform/rabbitmq/REQUIREMENTS.md (MQ).
import test from 'node:test';

import { NOT_BUILT } from '../../../tests/render.mjs';

test(
  'MQ-1 the operator and one broker cluster with replicas from values and storage',
  NOT_BUILT('MQ-1'),
);
test(
  'MQ-2 no application receives the administrative credential',
  NOT_BUILT('MQ-2'),
);
test(
  'MQ-4 the broker and its management interface stay inside the cluster',
  NOT_BUILT('MQ-4'),
);
test(
  'MQ-5 the release test publishes and consumes a message',
  NOT_BUILT('MQ-5'),
);
