import test from 'node:test';
import assert from 'node:assert/strict';
import {
  expectedOperatorObject,
  loadOperatorArtifact,
} from '../bootstrap/operator.mjs';

test('committed vendor artifact has the exact pinned inventory', () => {
  const artifact = loadOperatorArtifact();
  assert.equal(artifact.inventory.length, 26);
  assert.equal(new Set(artifact.inventory.map((entry) => entry.id)).size, 26);
  assert.equal(
    artifact.inventory.filter(
      (entry) => entry.object.kind === 'CustomResourceDefinition',
    ).length,
    11,
  );
  assert.equal(
    artifact.inventory.filter((entry) => entry.object.kind === 'Secret').length,
    0,
  );
  for (const entry of artifact.inventory)
    assert.doesNotThrow(() => expectedOperatorObject(entry.object));
});
