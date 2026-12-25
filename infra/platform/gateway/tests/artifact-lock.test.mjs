import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'vitest';

const gatewayDir = dirname(dirname(fileURLToPath(import.meta.url)));
const pinsPath = join(gatewayDir, 'pins.json');

/**
 * @param {string} filePath
 */
function fileSha256Hex(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

/**
 * @param {unknown} pins
 * @param {string} baseDir
 */
function verifyPinnedArtifacts(pins, baseDir) {
  assert.equal(typeof pins, 'object');
  assert.ok(pins && !Array.isArray(pins));
  const chart = /** @type {{ archive: string, sha256: string }} */ (pins.chart);
  const gatewayApi = /** @type {{ manifest: string, sha256: string }} */ (
    pins.gatewayApi
  );

  for (const [relativePath, expectedHex] of [
    [chart.archive, chart.sha256],
    [gatewayApi.manifest, gatewayApi.sha256],
  ]) {
    const absolutePath = join(baseDir, relativePath);
    const actualHex = fileSha256Hex(absolutePath);
    if (actualHex !== expectedHex) {
      throw new Error(
        `sha256 mismatch for ${relativePath}: expected ${expectedHex}, got ${actualHex}`,
      );
    }
  }
}

test('pins.json loads with JSON.parse and vendor bytes match locked sha256', () => {
  const pins = JSON.parse(readFileSync(pinsPath, 'utf8'));
  assert.equal(pins.chart.version, '42.4.1');
  assert.equal(pins.chart.archive, 'vendor/traefik-42.4.1.tgz');
  assert.equal(
    pins.chart.sha256,
    '80ea7246b74d5bcd1f86ac598feca6ba516a110dc0ad9e95dfda28d933b4acdb',
  );
  assert.equal(pins.gatewayApi.version, 'v1.6.3');
  assert.equal(pins.gatewayApi.channel, 'standard');
  assert.equal(
    pins.gatewayApi.manifest,
    'vendor/gateway-api-v1.6.3-standard.yaml',
  );
  assert.equal(
    pins.gatewayApi.sha256,
    '356c2b8e286a964dc20995435659ad1095386329974793af10bbfe3eff977fe5',
  );
  verifyPinnedArtifacts(pins, gatewayDir);
});
