import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReleaseValidationError } from '../release-tree/release-tree.errors.js';
import { availabilityOutcome, checkResult } from './outcome.mapper.js';

test('PUB-7 availability lines name the outcome, whether it changed, and the operator label', () => {
  const ok = (archived: boolean, changed: boolean) =>
    availabilityOutcome('novelist', 'ops', {
      status: 'ok',
      profileId: 'p',
      archived,
      changed,
    });
  assert.deepEqual(ok(true, true), {
    line: 'novelist archived changed=true operator="ops"',
    ok: true,
  });
  assert.deepEqual(ok(false, false), {
    line: 'novelist restored changed=false operator="ops"',
    ok: true,
  });
  assert.deepEqual(
    availabilityOutcome('ghost', 'ops', {
      status: 'refused',
      code: 'not-found',
    }),
    { line: 'ghost refused:not-found operator="ops"', ok: false },
  );
  assert.deepEqual(
    availabilityOutcome('novelist', 'ops', {
      status: 'unknown',
      failure: { phase: 'commit', sqlstate: '08006' },
    }),
    {
      line: 'novelist unknown phase=commit sqlstate=08006 operator="ops"',
      ok: false,
    },
  );
});

test('PUB-2 PUB-11 a refused tree is printed with its code, any other error as its own text', () => {
  const refusal = (error: Error) => checkResult({ ok: false, error });
  assert.deepEqual(
    refusal(new ReleaseValidationError('no-profiles', 'none found')),
    { settled: false, refusal: 'no-profiles: none found' },
  );
  assert.deepEqual(refusal(new Error('ENOENT: gone')), {
    settled: false,
    refusal: 'ENOENT: gone',
  });
});

test('PUB-1 a proven tree is printed as one line for each profile', () => {
  const profile = (key: string, sourceSequence: number) => ({
    manifest: {
      schemaVersion: 1 as const,
      key,
      sourceSequence,
      name: key,
      description: key,
      profileFile: 'profile.md',
      profileByteLength: 1,
      profileBodySha256: 'a'.repeat(64),
      skills: [],
    },
    body: 'x',
    skills: [],
    manifestDigest: `digest-${key}`,
  });
  const profiles = [profile('novelist', 2), profile('poet', 1)];
  assert.deepEqual(checkResult({ ok: true, profiles }), {
    settled: true,
    lines:
      '{"key":"novelist","sourceSequence":2,"manifestDigest":"digest-novelist"}\n' +
      '{"key":"poet","sourceSequence":1,"manifestDigest":"digest-poet"}',
  });
});
