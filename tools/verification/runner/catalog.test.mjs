import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { CACHE_PROFILE_SECTIONS } from '../suites/packages/cache/manifest.mjs';
import {
  REPO_ROOT,
  buildVerificationCatalog,
  buildVerificationPlan,
  discoverWorkspacePackages,
  resolveSubject,
  resolveWorkspaceName,
} from './catalog.mjs';

test('discoverWorkspacePackages reads direct child manifest names', () => {
  const repoRoot = mkdtempSync(join(tmpdir(), 'verify-catalog-'));
  mkdirSync(join(repoRoot, 'packages', 'db'), { recursive: true });
  mkdirSync(join(repoRoot, 'packages', 'cache'), { recursive: true });
  writeFileSync(
    join(repoRoot, 'packages', 'db', 'package.json'),
    JSON.stringify({ name: '@offscreen/cache' }),
  );
  writeFileSync(
    join(repoRoot, 'packages', 'cache', 'package.json'),
    JSON.stringify({ name: '@offscreen/cache' }),
  );

  const packages = discoverWorkspacePackages(repoRoot, 'packages');
  assert.deepEqual(
    packages.map((row) => row.manifestName),
    ['@offscreen/cache', '@offscreen/cache'],
  );
});

test('buildVerificationCatalog registers infra adapter and cache suite', () => {
  const catalog = buildVerificationCatalog(REPO_ROOT);
  assert.equal(catalog.infra.implementationStatus, 'registered');
  assert.equal(catalog.infra.adapter, 'suites/infra');

  const cacheRow = catalog.packages.find(
    (row) => row.manifestName === '@offscreen/cache',
  );
  assert.ok(cacheRow);
  assert.equal(cacheRow.implementationStatus, 'registered');
  assert.ok(!catalog.unimplemented.packages.includes('@offscreen/cache'));
  assert.ok(catalog.unimplemented.apps.length > 0);
});

test('resolveWorkspaceName rejects ambiguity when two manifests collide', () => {
  const discovered = [
    { dirName: 'db', manifestName: '@offscreen/cache' },
    { dirName: 'db2', manifestName: 'db' },
  ];
  const resolved = resolveWorkspaceName(discovered, 'db');
  assert.equal(resolved.ok, false);
  assert.match(resolved.message, /ambiguous/);
});

test('buildVerificationPlan rejects invalid cache profile', () => {
  const subject = resolveSubject('package', '@offscreen/cache', REPO_ROOT);
  assert.equal(subject.ok, true);
  const plan = buildVerificationPlan({
    subject: subject.subject,
    profile: 'not-a-profile',
  });
  assert.equal(plan.ok, false);
  assert.match(plan.message, /unknown profile/);
});

test('buildVerificationPlan marks live cache sections NOT-RUN without --live', () => {
  const subject = resolveSubject('package', '@offscreen/cache', REPO_ROOT);
  assert.equal(subject.ok, true);
  const plan = buildVerificationPlan({
    subject: subject.subject,
    profile: 'standard',
    live: false,
  });
  assert.equal(plan.ok, true);
  const admission = plan.plan.sections.find((row) => row.id === 'redis');
  assert.equal(admission.plannedStatus, 'NOT-RUN');
  assert.equal(plan.plan.incomplete, true);
});

test('buildVerificationPlan honors frozen profile section order', () => {
  const subject = resolveSubject('package', '@offscreen/cache', REPO_ROOT);
  assert.equal(subject.ok, true);
  const plan = buildVerificationPlan({
    subject: subject.subject,
    profile: 'stress',
    live: false,
  });
  assert.equal(plan.ok, true);
  assert.deepEqual(
    plan.plan.sections.map((row) => row.id),
    ['source', 'memory', 'pressure'],
  );
});

test('buildVerificationPlan marks live cache sections NOT-RUN without --live', () => {
  const subject = resolveSubject('package', '@offscreen/cache', REPO_ROOT);
  assert.equal(subject.ok, true);
  const plan = buildVerificationPlan({
    subject: subject.subject,
    profile: 'standard',
    live: false,
  });
  assert.equal(plan.ok, true);
  const redis = plan.plan.sections.find((row) => row.id === 'redis');
  assert.equal(redis.plannedStatus, 'NOT-RUN');
  const memory = plan.plan.sections.find((row) => row.id === 'memory');
  assert.equal(memory.plannedStatus, 'PLANNED');
  assert.equal(plan.plan.incomplete, true);
});

test('buildVerificationPlan rejects invalid cache profile', () => {
  const subject = resolveSubject('package', '@offscreen/cache', REPO_ROOT);
  assert.equal(subject.ok, true);
  const plan = buildVerificationPlan({
    subject: subject.subject,
    profile: 'not-a-profile',
  });
  assert.equal(plan.ok, false);
  assert.match(plan.message, /unknown profile/);
});

test('buildVerificationPlan honors cache profile section order', () => {
  const subject = resolveSubject('package', '@offscreen/cache', REPO_ROOT);
  assert.equal(subject.ok, true);
  const plan = buildVerificationPlan({
    subject: subject.subject,
    profile: 'full',
    live: false,
  });
  assert.equal(plan.ok, true);
  assert.deepEqual(
    plan.plan.sections.map((row) => row.id),
    [...CACHE_PROFILE_SECTIONS.full],
  );
});
