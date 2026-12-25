import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  RELEASE_API_PORT,
  parseKindTopology,
  readKindProfile,
  renderKindConfig,
} from './config.mjs';

const releaseProfile = readKindProfile('release');

test('canonical release profile matches committed kind.yaml topology', () => {
  const parsed = parseKindTopology(releaseProfile.kindYamlText, 'release');
  assert.equal(parsed.nodeCount, releaseProfile.nodeCount);
  assert.equal(parsed.nodeImage, releaseProfile.nodeImage);
  assert.equal(parsed.apiServerPort, RELEASE_API_PORT);
});

test('parseKindTopology rejects duplicate networking keys', () => {
  const duplicateAddress = releaseProfile.kindYamlText.replace(
    'nodes:',
    '  apiServerAddress: "127.0.0.1"\nnodes:',
  );
  assert.throws(
    () => parseKindTopology(duplicateAddress, 'release'),
    /duplicate networking key apiServerAddress/,
  );
});

test('parseKindTopology rejects unknown topology keys', () => {
  const unknownKey = releaseProfile.kindYamlText.replace(
    'networking:',
    'networking:\n  foo: bar',
  );
  assert.throws(
    () => parseKindTopology(unknownKey, 'release'),
    /unknown networking key foo/,
  );
});

test('renderKindConfig refuses a non-release port', () => {
  assert.throws(
    () => renderKindConfig(releaseProfile, RELEASE_API_PORT + 1),
    /requires apiServerPort/,
  );
});
