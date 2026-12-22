// Static check of docs/system/engineering-environment.md, "The three kinds of test are never mixed",
// "Unit tests are instant" and "Test services are the pinned ones", for this repository. The rules
// are in test-kinds.mjs. Run: node --test scripts/repo-tools/test-kinds.check.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { testKindProblems } from './test-kinds.mjs';

const read = (file) => readFileSync(file, 'utf8');
// Tracked files and new ones, so the check sees a test before it is committed.
const files = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard'],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
)
  .split('\n')
  // Throwaway prototypes are checked by nothing ("Every file is checked").
  .filter((file) => file && existsSync(file) && !file.includes('/prototypes/'));

test('no script, file, hook, tool or CI job mixes the three kinds of test', () => {
  assert.ok(files.length > 1000, `found ${files.length} files`);
  assert.deepEqual(testKindProblems({ files, read }), []);
});

test('the test services are the images and the Temporal CLI the repository pins', () => {
  const services = read('scripts/test-services.sh');
  const pinned = files
    .filter((file) => /^compose[^/]*\.ya?ml$/u.test(file))
    .flatMap((file) => [...read(file).matchAll(/image: (\S+)/gu)])
    .map(([, image]) => image);
  for (const name of [
    'postgres:',
    'redis:',
    'chrislusf/seaweedfs',
    'temporalio/temporal:',
  ]) {
    const used = new RegExp(`(?:^|\\s|\\()(${name}[^\\s)]+)`, 'mu').exec(
      services,
    )?.[1];
    assert.ok(pinned.includes(used), `${name} ${used}`);
  }
  const digest = /TEMPORAL_CLI_SHA256 =\s*'(\w{64})'/u.exec(
    read('apps/web/e2e/support/preconditions.ts'),
  )?.[1];
  assert.ok(digest);
  assert.match(services, new RegExp(`${digest}.*\\n?.*sha256sum --check`, 'u'));
});
