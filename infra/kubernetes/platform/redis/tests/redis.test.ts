// Specification tests of the Redis platform: platform/redis/REQUIREMENTS.md (RDS).
import { test } from 'vitest';

test.todo('RDS-1 one instance whose major version equals development');
test.todo('RDS-2 connections authenticate; the default user is off');
test.todo('RDS-3 nothing is persisted');
test.todo('RDS-4 memory is bounded and evicts least recently used keys');
test.todo('RDS-5 Redis admits only its users');
test.todo('RDS-6 the release test authenticates and pings');
test.todo(
  'RDS-7 the API counts and hears, the Worker tells, and neither does more',
);
