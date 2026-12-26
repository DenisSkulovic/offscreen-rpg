// Specification tests of release observability: platform/observability/REQUIREMENTS.md (OBR).
import { test } from 'vitest';

test.todo('OBR-1 one Collector receives OTLP');
test.todo(
  'OBR-2 the Collector gathers cluster state, kubelet metrics and container logs',
);
test.todo(
  'OBR-3 every signal goes to the endpoint in values; nothing in the cluster stores telemetry',
);
test.todo('OBR-4 signals carry the environment name from values');
test.todo('OBR-5 export uses a bounded in-memory queue');
test.todo('OBR-6 only the log collector uses host paths');
test.todo('OBR-8 only declared signals are sent on; the rest is counted');
