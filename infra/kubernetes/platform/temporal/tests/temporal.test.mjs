// Specification tests of the Temporal platform: platform/temporal/REQUIREMENTS.md (TMP).
import test from 'node:test';

import { NOT_BUILT } from '../../../tests/render.mjs';

test(
  'TMP-1 history and visibility persist only in PostgreSQL',
  NOT_BUILT('TMP-1'),
);
test(
  'TMP-3 the application namespaces are declared with their retention',
  NOT_BUILT('TMP-3'),
);
test(
  'TMP-4 the frontend admits only the API and the Worker',
  NOT_BUILT('TMP-4'),
);
test(
  'TMP-5 the web interface is cluster-internal when enabled',
  NOT_BUILT('TMP-5'),
);
test(
  'TMP-6 the release test reaches the frontend health check',
  NOT_BUILT('TMP-6'),
);
