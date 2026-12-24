// Specification tests of release observability: platform/observability/REQUIREMENTS.md (OBR).
import test from 'node:test';

import { NOT_BUILT } from '../../../tests/render.mjs';

test('OBR-1 one Collector receives OTLP', NOT_BUILT('OBR-1'));
test(
  'OBR-2 the Collector gathers cluster state, kubelet metrics and container logs',
  NOT_BUILT('OBR-2'),
);
test(
  'OBR-3 every signal goes to the endpoint in values; nothing in the cluster stores telemetry',
  NOT_BUILT('OBR-3'),
);
test(
  'OBR-4 signals carry the environment name from values',
  NOT_BUILT('OBR-4'),
);
test('OBR-5 export uses a bounded in-memory queue', NOT_BUILT('OBR-5'));
test('OBR-6 only the log collector uses host paths', NOT_BUILT('OBR-6'));
