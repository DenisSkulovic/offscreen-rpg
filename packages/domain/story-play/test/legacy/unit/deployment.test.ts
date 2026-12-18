import assert from 'node:assert/strict';
import { test } from 'node:test';
import { offscreenDeploymentSchema } from '../../../src/legacy/index.js';

test('accepts the three named deployments and unset', () => {
  for (const value of ['development-poc', 'staging', 'production', undefined]) {
    assert.equal(offscreenDeploymentSchema.parse(value), value);
  }
});

test('refuses every other value', () => {
  for (const value of ['', 'prod', 'Production', 'development', null, true]) {
    assert.equal(
      offscreenDeploymentSchema.safeParse(value).success,
      false,
      String(value),
    );
  }
});
