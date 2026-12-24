// Specification tests of the Redis platform: platform/redis/REQUIREMENTS.md (RDS).
import test from 'node:test';

import { NOT_BUILT } from '../../../tests/render.mjs';

test(
  'RDS-1 one instance whose major version equals development',
  NOT_BUILT('RDS-1'),
);
test(
  'RDS-2 connections authenticate; the default user is off',
  NOT_BUILT('RDS-2'),
);
test('RDS-3 nothing is persisted', NOT_BUILT('RDS-3'));
test(
  'RDS-4 memory is bounded and evicts least recently used keys',
  NOT_BUILT('RDS-4'),
);
test('RDS-5 Redis admits only the API and the Worker', NOT_BUILT('RDS-5'));
test('RDS-6 the release test authenticates and pings', NOT_BUILT('RDS-6'));
test(
  "RDS-7 the API's user runs the rate-limit count and nothing it does not use",
  NOT_BUILT('RDS-7'),
);
