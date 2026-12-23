// Specification: development inspection is configured only in the development deployment (SP-140,
// SP-141).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  inspectionConfigSchema,
  offscreenDeploymentSchema,
} from './environment.schema.js';

const development = { OFFSCREEN_DEPLOYMENT: 'development-poc' };

it('SP-140 the deployment is one of three names or unset', () => {
  for (const name of ['development-poc', 'staging', 'production', undefined]) {
    assert.ok(offscreenDeploymentSchema.safeParse(name).success);
  }
  for (const name of ['', 'development', 'Production']) {
    assert.ok(!offscreenDeploymentSchema.safeParse(name).success);
  }
});

it('SP-140 an allowlist is refused under any other deployment, and an empty configuration enables nothing', () => {
  for (const deployment of ['staging', 'production', undefined]) {
    assert.ok(
      !inspectionConfigSchema.safeParse({
        ['OFFSCREEN_DEPLOYMENT']: deployment,
        ['DEV_INSPECTORS']: 'u1',
      }).success,
    );
  }
  assert.equal(inspectionConfigSchema.parse({}).DEV_INSPECTORS, undefined);
});

it('SP-141 the allowlist is its comma-separated ids, trimmed, each of 1 to 256 characters', () => {
  const read = (inspectors: string) =>
    inspectionConfigSchema.safeParse({
      ...development,
      ['DEV_INSPECTORS']: inspectors,
    });
  assert.deepEqual(read(` U1 ,u2,${'x'.repeat(256)}`).data?.DEV_INSPECTORS, [
    'U1',
    'u2',
    'x'.repeat(256),
  ]);
  for (const refused of ['', 'u1,', 'u1, ,u2', 'x'.repeat(257)]) {
    assert.ok(!read(refused).success);
  }
});
