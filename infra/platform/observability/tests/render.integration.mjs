import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import process from 'node:process';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'vitest';
import { parse as parseYaml } from 'yaml';

const COPIED = ['clusters/kind', 'platform/common', 'platform/observability'];
const infra = fileURLToPath(new URL('../../../', import.meta.url));

/**
 * A copy of the group's files and of what they import. These cases tamper with values and locks,
 * and other suites read the checked-in ones at the same time, so nothing checked in is edited.
 */
function copySource() {
  const root = mkdtempSync(join(tmpdir(), 'obs-render-'));
  process.on('exit', () => rmSync(root, { recursive: true, force: true }));
  for (const folder of COPIED)
    cpSync(join(infra, folder), join(root, 'infra', folder), {
      recursive: true,
    });
  symlinkSync(join(infra, '../node_modules'), join(root, 'node_modules'));
  return join(root, 'infra/platform/observability');
}

const observabilityRoot = copySource();
const { OBSERVABILITY_RELEASE_ORDER } = await import(
  pathToFileURL(join(observabilityRoot, 'artifacts.mjs')).href
);

const locksRoot = join(observabilityRoot, 'locks');
const vendorRoot = join(observabilityRoot, 'vendor');
const LOCK_PATH = join(locksRoot, 'images.tsv');

const IMAGE_LOCK = readFileSync(LOCK_PATH, 'utf8');

/** @type {Record<string, { canonical: string, hex: string, repository: string }>} */
const LOCK_BY_ROLE = {};
for (const line of IMAGE_LOCK.split('\n').slice(1)) {
  const trimmed = line.trim();
  if (!trimmed) continue;
  const tab = trimmed.indexOf('\t');
  const role = trimmed.slice(0, tab);
  const canonical = trimmed.slice(tab + 1);
  const hex = canonical.split('@sha256:')[1];
  const repository = canonical.slice(0, canonical.indexOf('@sha256:'));
  LOCK_BY_ROLE[role] = { canonical, hex, repository };
}

test('vendor archives match pins.json sha256', () => {
  const pins = parseYaml(
    readFileSync(join(locksRoot, 'charts.yaml'), 'utf8'),
  ).charts;
  for (const release of OBSERVABILITY_RELEASE_ORDER) {
    const pin = pins[release.role];
    const archive = join(vendorRoot, `${pin.name}-${pin.version}.tgz`);
    const actual = createHash('sha256')
      .update(readFileSync(archive))
      .digest('hex');
    assert.equal(actual, pin.sha256);
  }
});
