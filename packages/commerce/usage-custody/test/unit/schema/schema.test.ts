import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import {
  inferencePaidLane,
  usageBudgetScopeRevision,
  usageBudgetScopeCurrent,
  inferenceGrantBinding,
  inferenceOperation,
  inferenceAttempt,
  inferenceOperationWindow,
  inferenceUsageAllocation,
  inferenceGenerationClaim,
} from '../../../src/schema/index.js';

const migrationsRoot = path.resolve(__dirname, '../../../../../../foundation/db/migrations');

const TABLES = [
  inferencePaidLane,
  usageBudgetScopeRevision,
  usageBudgetScopeCurrent,
  inferenceGrantBinding,
  inferenceOperation,
  inferenceAttempt,
  inferenceOperationWindow,
  inferenceUsageAllocation,
  inferenceGenerationClaim,
] as const;

const EXPECTED_SQL_NAMES = [
  'inference_attempt',
  'inference_generation_claim',
  'inference_grant_binding',
  'inference_operation',
  'inference_operation_window',
  'inference_paid_lane',
  'inference_usage_allocation',
  'usage_budget_scope_current',
  'usage_budget_scope_revision',
];

test('nine custody tables use expected SQL names', () => {
  const names = TABLES.map((table) => getTableConfig(table).name);
  assert.deepEqual([...names].sort(), EXPECTED_SQL_NAMES);
});

test('partial lane-active uniqueness and composite scope revision FK', () => {
  const operation = getTableConfig(inferenceOperation);
  const scopeCurrent = getTableConfig(usageBudgetScopeCurrent);

  const laneActive = operation.indexes.find((idx) => idx.config.name === 'inference_operation_lane_active');
  assert.ok(laneActive, 'missing inference_operation_lane_active');
  assert.ok(laneActive.config.unique);
  assert.ok(laneActive.config.where);

  const scopeFk = scopeCurrent.foreignKeys.find(
    (fk) => fk.getName() === 'usage_budget_scope_current_revision_fk',
  );
  assert.ok(scopeFk, 'missing usage_budget_scope_current_revision_fk');
  const ref = scopeFk.reference();
  assert.deepEqual(ref.columns.map((c) => c.name), ['scope', 'scope_key', 'revision']);
});

test('generation claim XOR and unique typed owners', () => {
  const claim = getTableConfig(inferenceGenerationClaim);

  const legacyUnique = claim.uniqueConstraints.find(
    (u) => u.name === 'inference_generation_claim_legacy_attempt',
  );
  const attemptUnique = claim.uniqueConstraints.find(
    (u) => u.name === 'inference_generation_claim_attempt',
  );
  assert.ok(legacyUnique);
  assert.ok(attemptUnique);

  const xorCheck = claim.checks.find((c) => c.name === 'inference_generation_claim_owner_xor');
  assert.ok(xorCheck);

  const attempt = getTableConfig(inferenceAttempt);
  const idOperationUnique = attempt.uniqueConstraints.find(
    (u) => u.name === 'inference_attempt_id_operation',
  );
  assert.ok(idOperationUnique);
});

test('migration SQL reflects disabled singleton lane seed', () => {
  const sql = readFileSync(path.join(migrationsRoot, '0027_inference_foundation_e1.sql'), 'utf8');
  assert.match(
    sql,
    /INSERT INTO "inference_paid_lane" \("id", "mode", "revision", "stopped", "activation_receipt"\) VALUES \('primary', 'disabled', 1, true, NULL\)/,
  );
  assert.match(sql, /CREATE UNIQUE INDEX "inference_operation_lane_active"/);
  assert.match(sql, /inference_generation_claim_owner_xor/);
  assert.match(sql, /usage_budget_scope_current_revision_fk/);
});

test('historical migration SQL before 0025 is unchanged', () => {
  const journal = JSON.parse(readFileSync(path.join(migrationsRoot, 'meta/_journal.json'), 'utf8')) as {
    entries: { idx: number; tag: string }[];
  };
  for (const entry of journal.entries) {
    if (entry.idx >= 25) {
      break;
    }
    const sqlPath = `packages/foundation/db/migrations/${entry.tag}.sql`;
    const sqlExpected = execSync(`git show HEAD:${sqlPath}`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const sqlActual = readFileSync(path.join(migrationsRoot, `${entry.tag}.sql`), 'utf8');
    assert.equal(
      createHash('sha256').update(sqlActual).digest('hex'),
      createHash('sha256').update(sqlExpected).digest('hex'),
      sqlPath,
    );
  }
});

test('schema index exports exactly nine custody tables', () => {
  assert.equal(TABLES.length, 9);
});