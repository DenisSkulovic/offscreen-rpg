import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { AuthorityDenied } from '@offscreen/stories';
import type { Tx } from '@offscreen/db';
import * as tables from '../../src/db/tables/index.js';
import { AuditUnavailable, recordAccess } from '../../src/inspection/audit.js';
import {
  devCapabilities,
  holdPermitted,
  inspectionConfigSchema,
} from '../../src/inspection/config.js';
import {
  designateInTransaction,
  InspectionRefused,
  requireInspector,
} from '../../src/inspection/designation.js';

const USER = '0b9f2c1e-6a53-4d8e-9a10-3f6f2f3a9c11';
const OTHER = '7c1d0a44-2b19-4f0e-8d55-1e9a6b2c4d22';
const STORY = '3a6e5d90-1c2b-4a7f-b8e4-9d0c1f2a3b33';
const actor = { userId: USER };
const cfg = inspectionConfigSchema.parse({
  OFFSCREEN_DEPLOYMENT: 'development-poc',
  DEV_INSPECTORS: `${OTHER}, ${USER}`,
});

/** A query recorder: returns the scripted rows of each statement in turn. */
function recorder(...results: unknown[][][]) {
  const statements: string[] = [];
  const db = drizzle((statement) => {
    statements.push(statement);
    return Promise.resolve({ rows: results.shift() ?? [] });
  });
  return { tx: db as unknown as Tx, statements };
}
const member = (canRead: boolean) => [['member-1', USER, false, canRead, true]];

test('boot matrix: DEV_INSPECTORS only under development-poc', () => {
  const ok = (input: Record<string, string>) =>
    inspectionConfigSchema.safeParse(input).success;
  assert.ok(ok({}));
  for (const deployment of ['development-poc', 'staging', 'production']) {
    assert.ok(ok({ OFFSCREEN_DEPLOYMENT: deployment }), deployment);
  }
  assert.ok(
    ok({ OFFSCREEN_DEPLOYMENT: 'development-poc', DEV_INSPECTORS: USER }),
  );
  assert.ok(!ok({ DEV_INSPECTORS: USER }));
  for (const deployment of ['staging', 'production', 'dev', '']) {
    assert.ok(
      !ok({ OFFSCREEN_DEPLOYMENT: deployment, DEV_INSPECTORS: USER }),
      deployment,
    );
  }
  for (const list of ['', ',', `${USER},`, 'x'.repeat(257)]) {
    assert.ok(
      !ok({ OFFSCREEN_DEPLOYMENT: 'development-poc', DEV_INSPECTORS: list }),
      list,
    );
  }
});

test('an opaque AuthN user id is allowed and compared without case folding', () => {
  const id = 'Zr8kQ2mN7pXyLw3TfB5hJdVc1aGsE9uK';
  const opaque = inspectionConfigSchema.parse({
    OFFSCREEN_DEPLOYMENT: 'development-poc',
    DEV_INSPECTORS: id,
  });
  assert.equal(devCapabilities(opaque, { userId: id }).inspect, true);
  assert.equal(
    devCapabilities(opaque, { userId: id.toLowerCase() }).inspect,
    false,
  );
});

test('capabilities are off unless deployment and allowlist both grant', () => {
  const off = { inspect: false, hold: false };
  assert.deepEqual(devCapabilities(cfg, actor), { inspect: true, hold: true });
  assert.deepEqual(
    devCapabilities(inspectionConfigSchema.parse({}), actor),
    off,
  );
  assert.deepEqual(devCapabilities(cfg, { userId: STORY }), off);
  // A hand-built config cannot bypass the deployment condition.
  assert.equal(
    holdPermitted(
      { OFFSCREEN_DEPLOYMENT: 'production', DEV_INSPECTORS: [USER] },
      actor,
    ),
    false,
  );
});

test('designation is self-granted, or refused with no statement', async () => {
  const refused = recorder();
  await assert.rejects(
    designateInTransaction(
      refused.tx,
      inspectionConfigSchema.parse({}),
      actor,
      STORY,
    ),
    InspectionRefused,
  );
  assert.equal(refused.statements.length, 0);

  const params: unknown[] = [];
  const db = drizzle((_statement, values) => {
    for (const value of values) {
      params.push(value);
    }
    return Promise.resolve({ rows: [] });
  });
  await designateInTransaction(db as unknown as Tx, cfg, actor, STORY);
  assert.deepEqual(params, [STORY, USER, USER, 'development-inspection']);
});

test('requireInspector locks the member and reads a live designation', async () => {
  const { tx, statements } = recorder(member(true), [
    ['development-inspection'],
  ]);
  assert.deepEqual(await requireInspector(tx, cfg, actor, STORY), {
    memberId: 'member-1',
    purpose: 'development-inspection',
  });
  assert.match(statements[0] ?? '', /"story_member".*for share/);
  assert.match(statements[1] ?? '', /"revoked_at" is null/);
  assert.match(
    statements[1] ?? '',
    /"expires_at" is null or .*"expires_at" > clock_timestamp\(\)/,
  );
});

test('every missing authority is the same denial', async () => {
  const denied = async (
    config: typeof cfg,
    ...results: unknown[][][]
  ): Promise<number> => {
    const { tx, statements } = recorder(...results);
    await assert.rejects(
      requireInspector(tx, config, actor, STORY),
      AuthorityDenied,
    );
    return statements.length;
  };
  // Outside the allowlist: nothing is queried.
  assert.equal(await denied(inspectionConfigSchema.parse({})), 0);
  // Non-member, and a member without can_read.
  assert.equal(await denied(cfg, []), 1);
  assert.equal(await denied(cfg, member(false)), 1);
  // Absent, revoked or expired: the filtered read returns no row.
  assert.equal(await denied(cfg, member(true), []), 2);
});

test('an audit write failure is audit_unavailable', async () => {
  const db = drizzle(() => Promise.reject(new Error('down')));
  await assert.rejects(
    recordAccess(db as unknown as Tx, {
      actorUserId: USER,
      storyId: STORY,
      action: 'manifest',
      purpose: 'development-inspection',
      outcome: 'ok',
      requestCorrelation: 'request-1',
    }),
    (error) => error instanceof AuditUnavailable,
  );
});

test('designation checks and audit shape', () => {
  const designation = getTableConfig(tables.storyDiagnosticDesignation);
  const dialect = new PgDialect();
  const checks = new Map(
    designation.checks.map((c) => [c.name, dialect.sqlToQuery(c.value).sql]),
  );
  assert.equal(
    checks.get('story_diagnostic_designation_self_grant_check'),
    'granted_by = user_id',
  );
  assert.deepEqual([...checks.keys()].sort(), [
    'story_diagnostic_designation_expiry_check',
    'story_diagnostic_designation_purpose_check',
    'story_diagnostic_designation_revoked_check',
    'story_diagnostic_designation_self_grant_check',
    'story_diagnostic_designation_user_id_check',
  ]);
  const access = getTableConfig(tables.storyDiagnosticAccess);
  assert.equal(access.foreignKeys.length, 0);
});
