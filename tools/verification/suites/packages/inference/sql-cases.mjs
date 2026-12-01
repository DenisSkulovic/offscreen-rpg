// IF-E1-16 T02: SQL case groups. Inert on import; run(ctx) is callable only with an
// admitted fixture (ctx = createFixtureDb result). All custody/fetch/clock access goes
// through deps.harness(ctx), an injected adapter (contract documented in the T02 receipt).
import { randomUUID } from 'node:crypto';
import { createFaultDatabase, activateHistoricalFixture, snapshotLegacyRows, syntheticIssuerHarness, synthesizeLookupBody, RUNTIME_ROLE, OPERATOR_ROLE, ABSENT_OPERATION_ID } from './fixture-db.mjs';

const fail = (code) => Object.assign(new Error(code), { code });
const eq = (a, b, code) => {
  if (JSON.stringify(a, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)) !==
      JSON.stringify(b, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))) throw fail(code);
};
const ok = (c, code) => { if (!c) throw fail(code); };
const n = (v) => Number(v);
const asList = (v) => (Array.isArray(v) ? v : [v]);
const sqlstateOf = (e) => { for (let c = e, i = 0; c && i < 4; c = c.cause, i += 1) if (typeof c.code === 'string' && /^[0-9A-Z]{5}$/.test(c.code)) return c.code; return null; };
const SQLSTATES = ['42501', '23505', '23514', '23503', '55P03'];
/** Custody refusal: the promise must resolve (or throw a harness custody error) with exactly {kind, code}; anything else is unexpected-error. */
const expectRefusal = async (p, { kind = 'refused', code }) => {
  let r;
  try { r = await p; } catch (e) { if (e?.custody) r = e.custody; else throw fail('unexpected-error'); }
  if (!r || r.kind === 'ok') throw fail('not-refused');
  if (r.kind !== kind || !asList(code).includes(r.code)) throw fail('refusal-mismatch');
};
/** SQL error: must reject with one of the listed SQLSTATEs. */
const expectSqlError = async (p, { sqlstate }) => {
  try { await p; } catch (e) {
    const st = sqlstateOf(e);
    if (st !== null && SQLSTATES.concat(asList(sqlstate)).includes(st) && asList(sqlstate).includes(st)) return;
    throw fail('unexpected-error');
  }
  throw fail('not-refused');
};
/** Fixture-owned error codes (activation helper) named per call site. */
const expectFixtureError = async (p, { code }) => {
  try { await p; } catch (e) { if (typeof e?.code === 'string' && asList(code).includes(e.code)) return; throw fail('unexpected-error'); }
  throw fail('not-refused');
};
const closeTerminal = async (h, s, o = {}) => { await h.declareSyntheticTerminal(s); return h.closeOperation(s, { reason: 'terminal', ...o }); };

const ENVELOPE = 39630;
const CHARGE = 12000;
const SETTLED = 24000;
const REQUIRED_TABLES = [
  'inference_paid_lane', 'inference_operation', 'inference_attempt', 'inference_operation_window',
  'inference_usage_allocation', 'inference_generation_claim', 'inference_grant_binding',
  'usage_budget_scope_current', 'usage_budget_scope_revision',
];

const FINANCE_SOURCE_TABLES = [
  ...REQUIRED_TABLES,
  'storyteller_funding', 'storyteller_run', 'storyteller_operation', 'storyteller_attempt', 'storyteller_usage_allocation',
  'storyteller_current_platform_policy', 'storyteller_current_owner_grant', 'generation',
];
const IDENTITY_ALLOWED = { story: ['id', 'owner_id'], user: ['id'] };
const MIGRATION_ROLE = 'verify_runtime';
/** Serialized owned-grant negatives: exact static SQL, undo only the single grant. Each must be refused not-authorized by the production catalog checker. */
const OWNED_GRANT_NEGATIVES = Object.freeze([
  { id: 'runtime-extra-user-name', port: 'runtime',
    grant: `GRANT SELECT ("name") ON "public"."user" TO "${RUNTIME_ROLE}"`,
    undo: `REVOKE SELECT ("name") ON "public"."user" FROM "${RUNTIME_ROLE}"` },
  { id: 'operator-user-id-grant-option', port: 'operator',
    grant: `GRANT SELECT ("id") ON "public"."user" TO "${OPERATOR_ROLE}" WITH GRANT OPTION`,
    undo: `REVOKE GRANT OPTION FOR SELECT ("id") ON "public"."user" FROM "${OPERATOR_ROLE}"` },
  { id: 'runtime-membership-third-role', port: 'runtime',
    grant: `GRANT "${RUNTIME_ROLE}" TO "${MIGRATION_ROLE}"`,
    undo: `REVOKE "${RUNTIME_ROLE}" FROM "${MIGRATION_ROLE}"` },
]);
const expectResult = (r, kind, code, label) => { if (r?.kind !== kind || r?.code !== code) throw fail(label); };
const expectBaseline = async (ports, label) => {
  for (const role of ['runtime', 'operator']) expectResult(await ports[role].inspectOperation(ABSENT_OPERATION_ID), 'refused', 'invalid-binding', `${label}-${role}-not-invalid-binding`);
};

const money = async (ctx, s) => {
  const f = (await ctx.q('SELECT reserved_microusd::text r, settled_microusd::text s FROM storyteller_funding WHERE id=$1', [s.accountId]))[0];
  const r = (await ctx.q('SELECT reserved_microusd::text r, settled_microusd::text s FROM storyteller_run WHERE id=$1', [s.runId]))[0];
  const w = await ctx.q(`SELECT scope, budget_id, actual_quantity::text a, pending_quantity::text p, unallocated_quantity::text u, released_quantity::text rel
    FROM inference_operation_window WHERE operation_id=$1 AND metric='microusd' ORDER BY scope, budget_id`, [s.operationId]);
  return { f, r, w };
};
const assertSettledOnce = async (ctx, s, amount = SETTLED) => {
  const m = await money(ctx, s);
  eq([n(m.f.s), n(m.f.r), n(m.r.s), n(m.r.r)], [amount, 0, amount, 0], 'money-not-settled-once');
  ok(m.w.length > 0 && m.w.every((x) => n(x.a) === amount && n(x.p) === 0), 'window-not-settled-once');
};
const twoRounds = async (h, s, opts = {}) => {
  await h.open(s, opts);
  for (const ordinal of [1, 2]) {
    const a = await h.reserve(s, ordinal, opts);
    await h.dispatch(s, a, opts);
    await h.settle(s, a, { charge: CHARGE, input: 78000, output: 500, ...opts });
  }
  return closeTerminal(h, s, opts);
};


// ---- T03: lost-COMMIT-ACK pairs (armed vs disarmed) and byte-level budget snapshots ----
const durable = async (ctx, s) => ({
  op: (await ctx.q('SELECT state, revision::text rev, admitted_attempts::text aa, dispatched_rounds::text dr, pending_microusd::text p, unallocated_microusd::text u, actual_microusd::text a FROM inference_operation WHERE id=$1', [s.operationId]))[0],
  attempts: await ctx.q('SELECT state, revision::text rev, (dispatch_hash IS NOT NULL) d, (receipt_hash IS NOT NULL) r FROM inference_attempt WHERE operation_id=$1 ORDER BY state, revision', [s.operationId]),
  money: await money(ctx, s),
  claims: n((await ctx.q('SELECT count(*)::int c FROM inference_generation_claim c JOIN inference_attempt a ON a.id=c.attempt_id WHERE a.operation_id=$1', [s.operationId]))[0].c),
});
const budgetRows = async (ctx, s) => ({
  funding: (await ctx.q('SELECT to_jsonb(x) r FROM storyteller_funding x WHERE id=$1', [s.accountId]))[0].r,
  run: (await ctx.q('SELECT to_jsonb(x) r FROM storyteller_run x WHERE id=$1', [s.runId]))[0].r,
  scopes: await ctx.q('SELECT to_jsonb(x)::text r FROM usage_budget_scope_current x ORDER BY scope, scope_key'),
  tables: await Promise.all(['inference_operation_window', 'inference_usage_allocation', 'inference_operation', 'inference_attempt'].map(async (t) => (await ctx.q(`SELECT count(*)::int c, md5(COALESCE(string_agg(j, ',' ORDER BY j), '')) h FROM (SELECT to_jsonb(x)::text j FROM ${t} x) q`))[0])),
});
/** Replay outcome: a custody refusal is an expected outcome to be asserted exactly; any other exception fails the case. */
const replayOutcome = async (p) => { try { return { threw: false, value: await p }; } catch (e) { if (e?.custody) return { threw: true, custody: e.custody }; throw e; } };
const expectAlreadyPending = (name) => (r) => ok(r.threw === true && r.custody?.code === 'already-pending', `${name}-replay-not-already-pending`);
const claimRows = (ctx, ext) => ctx.q(`SELECT issuer_namespace i, attempt_id::text a, legacy_attempt_id::text l FROM inference_generation_claim WHERE external_generation_id=$1 ORDER BY issuer_namespace`, [Buffer.from(ext, 'utf8')]);
/** Claim collision: structured ok/uncertain with the exact code, durable uncertain state, retained liability, zero debit, claim ownership unchanged. */
const assertHeldCollision = async (ctx, loser, result, { rowsBefore, ext }) => {
  eq([result.kind, result.value?.outcome, result.value?.code], ['ok', 'uncertain', 'receipt-conflict'], 'collision-not-uncertain');
  eq((await ctx.q('SELECT state FROM inference_attempt WHERE id=$1', [loser.a.attemptId]))[0].state, 'uncertain', 'collision-attempt-not-uncertain');
  const m = await money(ctx, loser.s);
  eq([n(m.f.s), n(m.r.s)], [0, 0], 'collision-debited');
  ok(m.w.some((x) => n(x.p) > 0 || n(x.u) > 0), 'collision-liability-released');
  eq(await claimRows(ctx, ext), rowsBefore, 'collision-claim-changed');
};
const stopsOf = async (ctx, s) => (await ctx.q(`SELECT f.stopped AS funding, (SELECT stopped FROM inference_paid_lane WHERE id='primary') AS lane FROM storyteller_funding f WHERE f.id=$1`, [s.accountId]))[0];
/** Canary: present in the exact invalid source response before normalization; absent from every persisted row (text and hex forms). */
const assertCanaryAbsent = async (ctx, h) => {
  ok(typeof h.canary === 'string' && h.canary.length > 0, 'canary-missing');
  const proof = h.sourceCanaryProof();
  ok(proof.length > 0 && proof.every((p) => p.containsCanary === true), 'canary-not-in-source-response');
  let dump = '';
  for (const t of ['inference_attempt', 'inference_operation', 'inference_generation_claim', 'inference_operation_window', 'inference_usage_allocation']) {
    dump += JSON.stringify(await ctx.q(`SELECT to_jsonb(x)::text r FROM ${t} x`));
  }
  ok(!dump.includes(h.canary) && !dump.includes(Buffer.from(h.canary, 'utf8').toString('hex')), 'canary-persisted');
};
/** Armed: fault fired and the caller saw commit-unknown. Disarmed twin (same operation): no fault, outcome ok. Durable rows equal the twin's
 * committed state. A fresh custody instance then replays with no POST, no handle/permit and no durable or counter change. */
const lostArmed = async (ctx, h, { name, act, replay, expectReplay }) => {
  const s = await h.newScenario({});
  const st = {};
  const out = await h.withLostCommit(s, (o) => act(s, st, o), { disarmed: false });
  const d = await durable(ctx, s);
  eq(out.fired, true, `${name}-fault-not-fired`);
  eq(out.outcome?.kind, 'unknown', `${name}-armed-outcome`);
  const f1 = h.fetchCount(); const d1 = await durable(ctx, s);
  const fresh = await h.freshCustody();
  const r = await replayOutcome(replay(s, st, fresh));
  expectReplay(r, name); // exact refusal or exact stored terminal result, never catch-anything
  eq(h.fetchCount(), f1, `${name}-replay-post`);
  eq(await durable(ctx, s), d1, `${name}-replay-changed-rows`);
  return { s, st, out, d, replay: r };
};
/** Independently owned disarmed control: the same operation without the fault; success is REQUIRED (not merely no exception). */
const lostControl = async (ctx, h, { name, act }) => {
  const s = await h.newScenario({});
  const st = {};
  const out = await h.withLostCommit(s, (o) => act(s, st, o), { disarmed: true });
  eq([out.fired, out.threw, out.outcome?.kind === 'unknown'], [false, false, false], `${name}-disarmed-outcome`);
  return { s, st, out, d: await durable(ctx, s) };
};
/** Armed then control in ONE fixture (only for scenarios that end proven-unused/settled so the single lane is free for the twin). */
const lostAckPair = async (ctx, h, { name, act, replay, expectReplay }) => {
  const armed = await lostArmed(ctx, h, { name, act, replay, expectReplay });
  const twin = await lostControl(ctx, h, { name, act });
  eq(armed.d, twin.d, `${name}-durable-differs-from-committed`);
  return { armed, twin, replay: armed.replay };
};
const one = async (h, opts = {}) => {
  const s = await h.newScenario(opts.scenario ?? {});
  await h.open(s);
  const a = await h.reserve(s, 1);
  await h.dispatch(s, a);
  return { s, a };
};
const norm = (v) => JSON.parse(JSON.stringify(v));

// ---- groups ----
async function migrationsRoles(ctx, h) {
  const t = await ctx.q(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name = ANY($1)`, [REQUIRED_TABLES]);
  eq(t.map((r) => r.table_name).sort(), [...REQUIRED_TABLES].sort(), 'tables-missing');
  const keys = await ctx.q(`SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema='public' AND column_name IN ('activity_id','workflow_id','external_generation_id') AND table_name LIKE 'inference_%'`);
  ok(keys.length >= 3 && keys.every((k) => k.data_type === 'bytea'), 'bytea-keys');
  const cons = await ctx.q(`SELECT conname, contype FROM pg_constraint WHERE conrelid::regclass::text LIKE 'inference_%'`);
  ok(cons.some((c) => c.contype === 'c' && /state/.test(c.conname)), 'state-check-missing');
  ok(cons.some((c) => c.contype === 'f'), 'fk-missing');
  const lane = (await ctx.q(`SELECT mode, stopped, activation_receipt FROM inference_paid_lane WHERE id='primary'`))[0];
  eq([lane.mode, lane.stopped, lane.activation_receipt], ['disabled', true, null], 'lane-not-disabled');
  eq(ctx.prefix.tags.length > 0 && !ctx.prefix.tags.some((x) => x.includes('inference_foundation_e1')), true, 'prefix-invalid');
  eq(await snapshotLegacyRows(ctx.q), ctx.historicalBefore, 'historical-bytes-changed');
  // role attributes and no PUBLIC rights
  const roles = await ctx.q(`SELECT rolname, rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls FROM pg_roles WHERE rolname = ANY($1)`, [[RUNTIME_ROLE, OPERATOR_ROLE]]);
  eq(roles.length, 2, 'roles-missing');
  ok(roles.every((r) => !r.rolsuper && !r.rolcreaterole && !r.rolcreatedb && !r.rolreplication && !r.rolbypassrls), 'role-attribute');
  const members = await ctx.q(`SELECT count(*)::int c FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname = ANY($1)`, [[RUNTIME_ROLE, OPERATOR_ROLE]]);
  eq(members[0].c, 0, 'role-membership');
  for (const role of [RUNTIME_ROLE, OPERATOR_ROLE]) {
    for (const tbl of REQUIRED_TABLES) {
      const p = (await ctx.q(`SELECT has_table_privilege($1,$2,'DELETE') d, has_table_privilege($1,$2,'TRUNCATE') t, has_table_privilege($1,$2,'UPDATE') u`, [role, tbl]))[0];
      ok(!p.d && !p.t && !p.u, 'table-privilege-broad');
    }
    for (const col of ['mode', 'activation_receipt']) {
      eq((await ctx.q(`SELECT has_column_privilege($1,'inference_paid_lane',$2,'UPDATE') x`, [role, col]))[0].x, false, 'lane-column-update');
    }
    eq((await ctx.q(`SELECT has_table_privilege($1,'inference_grant_binding','UPDATE') x`, [role]))[0].x, false, 'binding-update');
    eq((await ctx.q(`SELECT has_table_privilege($1,'storyteller_current_owner_grant','UPDATE') x, has_table_privilege($1,'storyteller_current_owner_grant','INSERT') y`, [role]))[0], { x: false, y: false }, 'grant-writable');
  }
  eq((await ctx.q(`SELECT has_table_privilege('public','inference_operation','SELECT') x`))[0].x, false, 'public-select');
  eq((await ctx.q(`SELECT has_column_privilege($1,'usage_budget_scope_current','revision','UPDATE') x`, [RUNTIME_ROLE]))[0].x, false, 'runtime-scope-pointer');
  eq((await ctx.q(`SELECT has_column_privilege($1,'usage_budget_scope_current','revision','UPDATE') x`, [OPERATOR_ROLE]))[0].x, true, 'operator-scope-pointer');
  // capability separation via actual role sessions
  await expectSqlError(h.asRole(RUNTIME_ROLE, `UPDATE inference_paid_lane SET mode='new-exclusive'`), { sqlstate: '42501' });
  await expectSqlError(h.asRole(OPERATOR_ROLE, `UPDATE inference_paid_lane SET activation_receipt='{}'::jsonb`), { sqlstate: '42501' });
  await expectSqlError(h.asRole(RUNTIME_ROLE, `INSERT INTO inference_grant_binding (operation_id) VALUES (gen_random_uuid())`), { sqlstate: '42501' });
  await expectSqlError(h.asRole(RUNTIME_ROLE, `UPDATE storyteller_current_owner_grant SET enabled=false`), { sqlstate: '42501' });
  const ports = await h.ports();
  ok(typeof ports.operator.publishScopeSnapshot === 'function' && typeof ports.operator.bindGrant === 'function' && typeof ports.operator.authorizeDispatch !== 'function' && typeof ports.operator.reserveAttempt !== 'function' && typeof ports.operator.openOperation !== 'function', 'operator-has-runtime-port');
  ok(typeof ports.runtime.authorizeDispatch === 'function' && typeof ports.runtime.publishScopeSnapshot !== 'function' && typeof ports.runtime.bindGrant !== 'function', 'runtime-has-operator-port');
  // effective identity and ACL facts (real catalog)
  const nIdent = (await ctx.q(`SELECT count(*)::int c FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname = ANY($1)`, [Object.keys(IDENTITY_ALLOWED)]))[0].c;
  eq(nIdent, 2, 'identity-relations-missing');
  for (const role of [RUNTIME_ROLE, OPERATOR_ROLE]) {
    for (const [tbl, allowed] of Object.entries(IDENTITY_ALLOWED)) {
      const qt = `"public"."${tbl}"`;
      eq((await ctx.q(`SELECT has_table_privilege($1::name,$2::text,'SELECT') x`, [role, qt]))[0].x, false, 'identity-table-select');
      const cols = (await ctx.q(`SELECT attname::text AS a FROM pg_attribute WHERE attrelid = $1::regclass AND attnum > 0 AND NOT attisdropped ORDER BY attnum`, [qt])).map((r) => r.a);
      ok(allowed.every((c) => cols.includes(c)) && cols.some((c) => !allowed.includes(c)), 'identity-columns-missing');
      for (const col of cols) {
        const x = (await ctx.q(`SELECT has_column_privilege($1::name,$2::text,$3::text,'SELECT') x`, [role, qt, col]))[0].x;
        eq(x, allowed.includes(col), `identity-column-select-${tbl}`);
      }
      if (tbl === 'user') ok(cols.includes('name') && cols.includes('email'), 'user-forbidden-columns-missing');
    }
  }
  const pub = (await ctx.q(
    `SELECT (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE n.nspname='public' AND c.relname = ANY($1) AND a.grantee = 0)
          + (SELECT count(*)::int FROM pg_attribute t JOIN pg_class c ON c.oid=t.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(t.attacl) a WHERE n.nspname='public' AND c.relname = ANY($1) AND t.attnum > 0 AND a.grantee = 0) AS c`,
    [[...FINANCE_SOURCE_TABLES, ...Object.keys(IDENTITY_ALLOWED)]]))[0].c;
  eq(pub, 0, 'public-finance-acl');
  // actual locked entry on each real role: absent valid operation id reaches the business read (catalog checker passed)
  await expectBaseline(ports, 'baseline');
  // serialized owned-grant negatives (fresh fixture only): admin grants exactly one extra right, actual port refuses, only that grant is undone
  eq(ctx.owned.migrationAdminRole, MIGRATION_ROLE, 'migration-role-unexpected');
  for (const neg of OWNED_GRANT_NEGATIVES) {
    await ctx.q(neg.grant);
    let outcome; let err = null; let restored = false;
    try { outcome = await ports[neg.port].inspectOperation(ABSENT_OPERATION_ID); } catch (e) { err = e; } finally {
      try { await ctx.q(neg.undo); restored = true; } catch { restored = false; }
    }
    if (!restored) throw fail(`${neg.id}-restore-failed`);
    if (err) throw fail(`${neg.id}-unexpected-error`);
    expectResult(outcome, 'refused', 'not-authorized', `${neg.id}-not-refused`);
    await expectBaseline(ports, `${neg.id}-restored`);
  }
  // in-owned-database target mismatch (no other database connection); the helper asserts exact refused/not-authorized
  const wrong = await h.wrongRoleOrDatabase();
  expectResult(wrong?.crossRole, 'refused', 'not-authorized', 'cross-role-not-refused');
  expectResult(wrong?.wrongDatabaseOid, 'refused', 'not-authorized', 'wrong-oid-not-refused');
}

async function historicalImport(ctx, h, deps) {
  const plan = await h.planLegacy();
  ok(plan.claimAdditions.length > 0, 'plan-empty');
  const before = await snapshotLegacyRows(ctx.q);
  const claimsBefore = n((await ctx.q('SELECT count(*)::int c FROM inference_generation_claim'))[0].c);
  const common = { owned: ctx.owned, adminDatabase: ctx.adminDatabase, verifyLegacyFact: h.verifyLegacyFact, expectedPlan: plan };
  const assertDisabledClean = async (code) => {
    const l = (await ctx.q(`SELECT mode, stopped, activation_receipt FROM inference_paid_lane WHERE id='primary'`))[0];
    eq([l.mode, l.stopped, l.activation_receipt], ['disabled', true, null], `${code}-lane`);
    eq(n((await ctx.q('SELECT count(*)::int c FROM inference_generation_claim'))[0].c), claimsBefore, `${code}-claims`);
    eq(await snapshotLegacyRows(ctx.q), before, `${code}-history`);
  };
  // injected failure after inserts, before CAS
  await expectFixtureError(activateHistoricalFixture({ ...common, failAfterClaims: true }), { code: 'injected-after-claims' });
  await assertDisabledClean('fail-after-claims');
  // not an owned object / forged JSON
  await expectFixtureError(activateHistoricalFixture({ ...common, owned: { ...ctx.owned } }), { code: 'not-owned-fixture' });
  // stale plan after altered original row (explicit planted fault, journaled)
  const planted = await h.plantAlteredOriginal();
  await expectFixtureError(activateHistoricalFixture(common), { code: ['stale-plan', 'plan-refused'] });
  await h.restoreOriginal(planted);
  await assertDisabledClean('stale');
  // conflicting owner claim made by a real conflicting claim row (not preseeded collision substitute)
  const conflict = await h.plantConflictingClaim();
  await expectFixtureError(activateHistoricalFixture(common), { code: ['plan-refused'] });
  await h.removePlantedClaim(conflict);
  eq(n((await ctx.q('SELECT count(*)::int c FROM inference_generation_claim'))[0].c), claimsBefore, 'conflict-leftover');
  // positive atomic activation
  const out = await activateHistoricalFixture(common);
  eq(out.claimsImported, plan.claimAdditions.length, 'claims-imported');
  const lane = (await ctx.q(`SELECT mode, stopped, activation_receipt a, revision FROM inference_paid_lane WHERE id='primary'`))[0];
  eq([lane.mode, lane.stopped, lane.a.fixture, lane.a.verifiedEvidenceDigest], ['new-exclusive', false, true, plan.planHash], 'activation-state');
  eq(await snapshotLegacyRows(ctx.q), before, 'history-changed');
  const claims = await ctx.q(`SELECT legacy_attempt_id, attempt_id, convert_from(external_generation_id,'UTF8') ext FROM inference_generation_claim WHERE legacy_attempt_id IS NOT NULL`);
  ok(claims.length === claimsBefore + plan.claimAdditions.length && claims.every((c) => c.attempt_id === null), 'claim-shape');
  // known history counted once: 400 µUSD, 2000/166 tokens
  const hist = (await ctx.q(`SELECT charged_microusd::text c, prompt_tokens p, completion_tokens o FROM storyteller_attempt WHERE state='settled' AND provider_id IS NOT NULL`))[0];
  eq([n(hist.c), n(hist.p), n(hist.o)], [400, 2000, 166], 'historical-fact');
  // second activation attempt cannot repeat (lane no longer pristine)
  await expectFixtureError(activateHistoricalFixture(common), { code: ['lane-not-pristine'] });
  // generic settled candidate with same issuer/id conflicts, holds, no double debit
  const collision = await h.settleCollidingCandidate(plan.claimAdditions[0]);
  eq(collision.claimPreserved, true, 'collision-claim-lost');
  eq([collision.uncertain, collision.retainedLiability], [true, true], 'collision-not-uncertain-with-liability');
  eq(n((await ctx.q('SELECT count(*)::int c FROM inference_generation_claim WHERE legacy_attempt_id=$1', [plan.claimAdditions[0].legacyAttemptId]))[0].c), 1, 'collision-claim-count');
  eq(collision.newDebitMicrousd, 0, 'collision-double-debit');
}

// ---- IF-E1-18 T06: actual history-projection threshold proof (own fresh owned fixture; SQL NOT RUN offline) ----
const HISTORY_BUDGET = 'plat-history-money';
const planEntry = (plan, budgetId) => plan.entries.find((e) => e.scope === 'platform' && e.budgetId === budgetId && e.metric === 'microusd');
const legacyWitness = async (ctx) => {
  const a = await ctx.q(`SELECT a.id::text id, a.account_id::text acct, a.run_id::text run, a.generation_id::text gen, to_jsonb(a)::text r FROM storyteller_attempt a WHERE a.state='settled' AND a.provider_id IS NOT NULL AND a.charged_microusd=400`);
  eq(a.length, 1, 'legacy-row-count');
  const [{ id, acct, run, gen, r }] = a;
  const text = async (sqlText, v) => (await ctx.q(sqlText, [v])).map((x) => x.r);
  return {
    attempt: r,
    funding: await text('SELECT to_jsonb(x)::text r FROM storyteller_funding x WHERE id=$1', acct),
    run: await text('SELECT to_jsonb(x)::text r FROM storyteller_run x WHERE id=$1', run),
    operation: await text('SELECT to_jsonb(x)::text r FROM storyteller_operation x WHERE generation_id=$1', gen),
    generation: await text('SELECT to_jsonb(x)::text r FROM generation x WHERE id=$1', gen),
    claim: await text('SELECT to_jsonb(x)::text r FROM inference_generation_claim x WHERE legacy_attempt_id=$1 ORDER BY issuer_namespace', id),
  };
};
async function historyProjection(ctx, h) {
  const s = await h.newScenario({ historyProjection: true, platformCap: 40030, accountCap: 50000, accountLimit: 200000, runLimit: 200000 });
  const witness = await legacyWitness(ctx);
  eq(witness.claim.length, 1, 'legacy-claim-missing');
  eq(await h.retainedClaimCensus(), 1, 'retained-claim-census');
  const legacy = JSON.parse(witness.attempt);
  eq([n(legacy.charged_microusd), legacy.prompt_tokens, legacy.completion_tokens], [400, 2000, 166], 'legacy-fact-changed');
  eq([n(JSON.parse(witness.funding[0]).settled_microusd), n(JSON.parse(witness.run[0]).settled_microusd), n(JSON.parse(witness.run[0]).admitted_attempts)], [400, 400, 1], 'legacy-funding-run');
  const v1 = (await ctx.q(`SELECT revision FROM usage_budget_scope_current WHERE scope='platform' AND scope_key='platform'`))[0];
  eq(n(v1.revision), 1, 'history-rev1-pointer');
  // Protected publication crossing: a valid-looking rev2 (only plat-history-money -> v2/40029) submitted through an operator whose legacy
  // verifier is unproved must be refused invalid-history with no persisted change. (SQL segment: NOT RUN offline.)
  const platBefore = await h.scopeState('platform', 'platform');
  const finBefore = await budgetRows(ctx, s);
  const unprovedDefs = platBefore.snapshot.definitions.map((d) => (d.id === HISTORY_BUDGET ? { ...d, version: 2, limit: '40029' } : d));
  const unproved = await h.submitScopeUnproved('platform', 'platform', { definitions: unprovedDefs, retired: platBefore.snapshot.retired ?? [], expectedRevision: 1, revision: 2 });
  eq([unproved?.kind, unproved?.code], ['refused', 'invalid-history'], 'history-unproved-not-refused');
  eq(await h.scopeState('platform', 'platform'), platBefore, 'history-unproved-scope-changed');
  eq(await budgetRows(ctx, s), finBefore, 'history-unproved-financial-changed');
  eq(await legacyWitness(ctx), witness, 'history-unproved-legacy-changed');
  // rev2 / v2 cap 40029: original 400 + 39630 envelope = 40030 must be refused by the real runtime
  eq(await h.publishHistoryProjectionCap(40029), { revision: 2, version: 2, limit: 40029 }, 'history-v2-publication');
  const rowsAtV2 = await budgetRows(ctx, s);
  const refused = await h.open(s); // actual runtime openOperation; a bind failure would throw and fail the case
  eq([refused.kind, refused.code], ['refused', 'insufficient-allowance'], 'history-v2-not-refused');
  eq(await budgetRows(ctx, s), rowsAtV2, 'history-v2-refusal-rows-changed');
  eq(n((await ctx.q('SELECT count(*)::int c FROM inference_operation WHERE id=$1', [s.operationId]))[0].c), 0, 'history-v2-operation-row');
  eq(n((await ctx.q('SELECT count(*)::int c FROM inference_operation_window WHERE operation_id=$1', [s.operationId]))[0].c), 0, 'history-v2-window-rows');
  // rev3 / v3 cap 40030 restored; same scenario, grant and intent deadline; E 39630 admits
  eq(await h.publishHistoryProjectionCap(40030), { revision: 3, version: 3, limit: 40030 }, 'history-v3-publication');
  const deadline = s.deadlineMs;
  const admitted = await h.open(s);
  eq(admitted.kind, 'ok', 'history-v3-not-admitted');
  eq(s.deadlineMs, deadline, 'history-deadline-replaced');
  eq(n((await ctx.q('SELECT count(*)::int c FROM inference_grant_binding WHERE operation_id=$1', [s.operationId]))[0].c), 1, 'history-binding-count');
  eq(n((await ctx.q('SELECT count(*)::int c FROM storyteller_current_owner_grant WHERE run_id=$1', [s.runId]))[0].c), 1, 'history-replacement-grant');
  eq(n((await ctx.q('SELECT envelope_microusd::text e FROM inference_operation WHERE id=$1', [s.operationId]))[0].e), ENVELOPE, 'history-envelope');
  // resolver discriminator: the v2 composition is valid, so the refusal is history, not budget composition
  const plan = await h.storedPlanOf(s);
  const hist3 = planEntry(plan, HISTORY_BUDGET); const inherited = planEntry(plan, 'plat-money');
  eq([hist3?.limit, hist3?.definitionRevision, hist3?.reservedQuantity], ['40030', 3, String(ENVELOPE)], 'history-v3-plan-entry');
  eq([inherited?.limit, inherited?.definitionRevision, inherited?.reservedQuantity], ['100000', 1, String(ENVELOPE)], 'inherited-plan-entry');
  const atV2 = await h.resolvePlanWithPlatformSnapshot(s, 2);
  eq(atV2.kind, 'allowed', 'history-v2-plan-denied');
  const hist2 = planEntry(atV2.plan, HISTORY_BUDGET); const inherited2 = planEntry(atV2.plan, 'plat-money');
  eq([hist2?.limit, hist2?.definitionRevision, hist2?.reservedQuantity], ['40029', 2, String(ENVELOPE)], 'history-v2-plan-entry');
  eq([inherited2?.limit, inherited2?.definitionRevision], ['100000', 1], 'inherited-v2-plan-entry');
  // two real dispatches, two fake 12000 charges; second dispatch: C = 400 + 12000, U+P = 27630, total exactly 40030
  const historyWindow = async () => (await ctx.q(`SELECT actual_quantity::text a, pending_quantity::text p, unallocated_quantity::text u, released_quantity::text rel FROM inference_operation_window WHERE operation_id=$1 AND metric='microusd' AND scope='platform' AND budget_id=$2`, [s.operationId, HISTORY_BUDGET]))[0];
  for (const ordinal of [1, 2]) {
    const a = await h.reserve(s, ordinal);
    await h.dispatch(s, a);
    await h.settle(s, a, { charge: CHARGE, input: 78000, output: 500 });
    if (ordinal === 1) {
      const w = await historyWindow();
      eq([n(w.a), n(w.p) + n(w.u), n(w.rel)], [CHARGE, ENVELOPE - CHARGE, 0], 'history-window-after-first');
    }
  }
  eq(400 + CHARGE + (ENVELOPE - CHARGE), 40030, 'history-threshold-arithmetic');
  const closed = await closeTerminal(h, s);
  eq(closed.kind, 'ok', 'history-close-failed');
  await assertSettledOnce(ctx, s);
  eq((await ctx.q('SELECT state FROM inference_operation WHERE id=$1', [s.operationId]))[0].state, 'closed', 'history-operation-not-closed');
  const op = (await ctx.q('SELECT actual_microusd::text a, pending_microusd::text p, unallocated_microusd::text u FROM inference_operation WHERE id=$1', [s.operationId]))[0];
  eq([n(op.a), n(op.p), n(op.u)], [SETTLED, 0, 0], 'history-operation-actual');
  eq(await legacyWitness(ctx), witness, 'legacy-facts-changed');
  eq(await h.retainedClaimCensus(), 1, 'retained-claim-census-after');
  return { historyV2Limit: 40029, historyV3Limit: 40030, refusedAtV2: true, admittedAtV3: true, plannedEnvelope: ENVELOPE, settledTotal: SETTLED, legacyChargeMicrousd: 400 };
}

async function compositeAccountEvolution(ctx, h) {
  // 39630 envelope, platform 100000 / account-route 50000, two charges of 12000, close
  const s = await h.newScenario({ accountLimit: 200000, runLimit: 200000, platformCap: 100000, accountCap: 50000 });
  await h.open(s);
  const env = (await ctx.q('SELECT envelope_microusd::text e FROM inference_operation WHERE id=$1', [s.operationId]))[0];
  eq(n(env.e), ENVELOPE, 'envelope');
  const before = h.fetchCount();
  const closed = await twoRoundsOpened(h, s);
  eq(closed.kind, 'ok', 'close-failed');
  eq(h.fetchCount() - before, 2, 'fetch-count');
  await assertSettledOnce(ctx, s);
  const op = (await ctx.q('SELECT actual_microusd::text a, unallocated_microusd::text u, pending_microusd::text p FROM inference_operation WHERE id=$1', [s.operationId]))[0];
  eq([n(op.a), n(op.p)], [SETTLED, 0], 'operation-actual');
  // idempotent re-close and re-settle do not debit again
  const first = closed.value;
  const again = await h.closeOperation(s, { reason: 'terminal', repeat: true });
  eq([again.kind, again.value], ['ok', first], 'second-close-receipt');
  await assertSettledOnce(ctx, s);
  // replacement grant two-round 39630 denied (26000 remains in account window)
  const s2 = await h.newScenario({ share: s, replaceGrant: true });
  await expectRefusal(h.open(s2), { code: 'insufficient-allowance' });
  await assertSettledOnce(ctx, s);
  // compatible cap 80000 admits; lowering to 20000 denies and preserves actual 24000
  await h.publishCap(s, { scope: 'account', cap: 80000 });
  const s3 = await h.newScenario({ share: s, replaceGrant: true });
  const r3 = await h.open(s3);
  eq(r3.kind, 'ok', 'cap-80000-denied');
  await h.publishCap(s, { scope: 'account', cap: 20000 });
  const s4 = await h.newScenario({ share: s, replaceGrant: true });
  await expectRefusal(h.open(s4), { code: 'insufficient-allowance' });
  const act = n((await ctx.q(`SELECT sum(actual_quantity)::text a FROM inference_operation_window WHERE operation_id=$1 AND metric='microusd' AND scope='account'`, [s.operationId]))[0].a);
  ok(act >= SETTLED, 'actual-not-preserved');
}

async function compositeSharedPlatform(ctx, h) {
  // genuinely fresh platform history (own owned fixture): cap 60000, no earlier consumption
  const pa = await h.newScenario({ platformCap: 60000 });
  await h.open(pa);
  await twoRoundsOpened(h, pa);
  await assertSettledOnce(ctx, pa);
  const pb = await h.newScenario({ secondAccount: true });
  await expectRefusal(h.open(pb), { code: 'insufficient-allowance' }); // 60000 - 24000 < 39630
  return { platformCap: 60000, firstSettled: SETTLED };
}

async function compositeScopeAndRollback(ctx, h) {
  // Missing snapshot refuses; an explicit EMPTY present snapshot is valid authority (no account-specific definition allocates) and admits.
  const sm = await h.newScenario({ scopeVariant: 'missing' });
  await expectRefusal(h.open(sm), { code: ['authority-drift', 'insufficient-allowance'] });
  eq(n((await ctx.q('SELECT count(*)::int c FROM inference_operation WHERE id=$1', [sm.operationId]))[0].c), 0, 'scope-missing-row');
  const se = await h.newScenario({ scopeVariant: 'empty' });
  const empty = await h.open(se);
  eq(empty.kind, 'ok', 'scope-empty-not-admitted');
  eq(n((await ctx.q('SELECT count(*)::int c FROM inference_operation WHERE id=$1 AND state=$2', [se.operationId, 'open']))[0].c), 1, 'scope-empty-row');
  const emptySnapshot = (await ctx.q(`SELECT r.snapshot FROM usage_budget_scope_current c JOIN usage_budget_scope_revision r ON r.scope=c.scope AND r.scope_key=c.scope_key AND r.revision=c.revision WHERE c.scope='account' AND c.scope_key=$1`, [se.accountId]))[0]?.snapshot;
  eq(emptySnapshot?.definitions, [], 'scope-empty-snapshot-not-present-empty');
  eq(n((await ctx.q(`SELECT count(*)::int c FROM inference_operation_window WHERE operation_id=$1 AND scope='account' AND budget_id='acct-money'`, [se.operationId]))[0].c), 0, 'scope-empty-account-allocation');
  ok(n((await ctx.q(`SELECT count(*)::int c FROM inference_operation_window WHERE operation_id=$1 AND scope='platform' AND metric='microusd'`, [se.operationId]))[0].c) > 0, 'scope-empty-other-authority-dropped');
  eq((await closeTerminal(h, se)).kind, 'ok', 'scope-empty-close'); // terminal before any later case
  // incompatible revision: production rule scope-policies.ts definitionsCompatible/validateStableDefinitionEvolution -> 'invalid-history'
  const ir = await h.newScenario({});
  const inc = await h.publishIncompatibleRevision(ir);
  eq([inc.result.kind, inc.result.code], ['refused', 'invalid-history'], 'incompatible-revision-accepted');
  eq([inc.after, inc.before], [inc.knownRevision, inc.knownRevision], 'incompatible-revision-pointer-moved');
  eq((await h.open(ir)).kind, 'ok', 'incompatible-revision-admission-not-on-n');
  // rollback on one exhausted entry leaves every budget untouched
  const ex = await h.newScenario({ exhaustOneEntry: true });
  await h.releaseLane(); // close proven-unused/settled operations BEFORE the snapshot so the refusal comparison is byte-exact
  const snap = await budgetRows(ctx, ex);
  await expectRefusal(h.open(ex), { code: 'insufficient-allowance' });
  eq(await budgetRows(ctx, ex), snap, 'rollback-budget-rows-changed');
  eq(n((await ctx.q('SELECT count(*)::int c FROM inference_operation_window WHERE operation_id=$1', [ex.operationId]))[0].c), 0, 'rollback-windows');

  const retirement = await retirementIntegrity(ctx, h); // IF-E1-19: actual retired-ID discriminator

  const fx = await h.newScenario({ window: { kind: 'fixed' } });
  await h.open(fx);
  await h.crossFixedBoundaryWithDbClock(fx);
  const held = await money(ctx, fx);
  ok(held.w.some((x) => n(x.u) > 0 || n(x.p) > 0), 'fixed-reset-released-unresolved');
  return { ...retirement, accountEvolutionRevisions: 'published' };
}

// ---- IF-E1-19 T03: permanent retirement identity, lane-wide quiescence, absolute DB expiry (actual operator; no raw scope writes) ----
const RETIRE_WINDOW_SECONDS = 15;
const RETIRE_MS = RETIRE_WINDOW_SECONDS * 1000;
const PROPOSED_RETIRED_AT = '2000-01-01T00:00:00.000Z'; // deliberately ancient: a client timestamp must never age a tombstone
const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);
const eqc = (a, b, code) => eq(sortKeys(a), sortKeys(b), code); // jsonb does not preserve key order
const expectScopeRefusal = (r, code, name) => eq([r?.kind, r?.code], ['refused', code], name);
/** Exact request that retires `ids` from the PERSISTED previous snapshot: prior markers carried verbatim, new markers carry the exact previous definition. */
const retireRequest = (state, ids, retiredAt = PROPOSED_RETIRED_AT) => ({
  definitions: state.snapshot.definitions.filter((d) => !ids.includes(d.id)),
  retired: [...state.snapshot.retired, ...state.snapshot.definitions.filter((d) => ids.includes(d.id)).map((definition) => ({ definition, retiredAt }))],
});
/** Pointer, every immutable revision row (bytes), every other pointer and every financial row involved: refusals must leave all of it unchanged. */
const retirementLedger = async (ctx, h, scope, scopeKey, ...scenarios) => ({
  scope: await h.scopeState(scope, scopeKey),
  allRevisions: (await ctx.q(`SELECT count(*)::int c, md5(COALESCE(string_agg(j, ',' ORDER BY j), '')) h FROM (SELECT to_jsonb(x)::text j FROM usage_budget_scope_revision x) q`))[0],
  financial: await Promise.all(scenarios.map((x) => budgetRows(ctx, x))),
});
const assertLaneQuiescent = async (ctx, name) => {
  eq(n((await ctx.q(`SELECT count(*)::int c FROM inference_operation WHERE state IN ('open','held','uncertain')`))[0].c), 0, `${name}-operation-open`);
  const w = (await ctx.q(`SELECT COALESCE(sum(pending_quantity),0)::text p, COALESCE(sum(unallocated_quantity),0)::text u FROM inference_operation_window`))[0];
  eq([n(w.p), n(w.u)], [0, 0], `${name}-exposure`);
};
const closeUnused = async (ctx, h, s, name) => {
  eq((await closeTerminal(h, s)).kind, 'ok', `${name}-close`);
  eq((await ctx.q('SELECT state FROM inference_operation WHERE id=$1', [s.operationId]))[0].state, 'closed', `${name}-not-closed`);
  const w = (await ctx.q('SELECT COALESCE(sum(pending_quantity),0)::text p, COALESCE(sum(unallocated_quantity),0)::text u FROM inference_operation_window WHERE operation_id=$1', [s.operationId]))[0];
  eq([n(w.p), n(w.u)], [0, 0], `${name}-pending`);
};
/** A refusal through the real operator that leaves pointer, revision rows and financial rows byte-identical. */
const refuseUnchanged = async (ctx, h, scope, scopeKey, req, code, name, ...scenarios) => {
  const before = await retirementLedger(ctx, h, scope, scopeKey, ...scenarios);
  expectScopeRefusal(await h.submitScope(scope, scopeKey, req), code, name);
  eqc(await retirementLedger(ctx, h, scope, scopeKey, ...scenarios), before, `${name}-changed-state`);
};

async function retirementIntegrity(ctx, h) {
  await h.releaseLane(); // prior proven-unused/settled operations are released through actual closure first
  const A = await h.newScenario({ recipeId: 'direct.v1', accountCap: 150_000, window: { kind: 'rolling', durationSeconds: RETIRE_WINDOW_SECONDS } });
  const before0 = await h.scopeState('account', A.accountId);
  const acct = before0.snapshot.definitions.find((d) => d.id === 'acct-money');
  ok(acct && before0.snapshot.definitions.length === 1 && before0.snapshot.retired.length === 0, 'retire-a-definition-missing');
  eqc(acct.window, { kind: 'rolling', durationSeconds: RETIRE_WINDOW_SECONDS }, 'retire-a-window');
  eq(n((await ctx.q('SELECT count(*)::int c FROM inference_operation WHERE account_id=$1', [A.accountId]))[0].c), 0, 'retire-a-has-operation');
  eq([n((await money(ctx, A)).f.r), n((await money(ctx, A)).f.s)], [0, 0], 'retire-a-funding-not-zero');

  // 1. Foreign-account operation B is open: A's own exact retirement must refuse (global lane guard, not scope-local).
  const B = await h.newScenario({ recipeId: 'direct.v1' });
  eq((await h.open(B)).kind, 'ok', 'retire-foreign-open');
  ok(B.accountId !== A.accountId, 'retire-foreign-same-account');
  await refuseUnchanged(ctx, h, 'account', A.accountId, retireRequest(before0, ['acct-money']), 'unresolved-liability', 'retire-foreign-open-refusal', A, B);
  await closeUnused(ctx, h, B, 'retire-foreign');

  // 2. Lane quiescent: the current platform money definition is never retired in E1, regardless of expiry (inherited cap unchanged).
  await assertLaneQuiescent(ctx, 'retire-platform');
  const platBefore = await h.scopeState('platform', 'platform');
  ok(platBefore.snapshot.definitions.some((d) => d.id === 'plat-money'), 'retire-platform-money-missing');
  await refuseUnchanged(ctx, h, 'platform', 'platform', retireRequest(platBefore, ['plat-money']), 'invalid-history', 'retire-platform-refusal', A);
  eqc((await h.scopeState('platform', 'platform')).snapshot, platBefore.snapshot, 'retire-platform-cap-changed');

  // 3. A's own unused operation is open: unresolved-liability; closed through the actual terminal port.
  eq((await h.open(A)).kind, 'ok', 'retire-own-open');
  await refuseUnchanged(ctx, h, 'account', A.accountId, retireRequest(before0, ['acct-money']), 'unresolved-liability', 'retire-own-open-refusal', A);
  await closeUnused(ctx, h, A, 'retire-own');

  // 4. A settled current-window charge (one fake charge 12000, direct recipe) refuses until the ABSOLUTE DB cutoff.
  const A2 = await h.newScenario({ share: A, replaceGrant: true, recipeId: 'direct.v1' });
  eq((await h.open(A2)).kind, 'ok', 'retire-settled-open');
  const att = await h.reserve(A2, 1);
  await h.dispatch(A2, att);
  await h.settle(A2, att, { charge: CHARGE, input: 78000, output: 500 });
  await closeUnused(ctx, h, A2, 'retire-settled');
  const disp = await ctx.q('SELECT (extract(epoch from dispatch_at) * 1000)::bigint::text ms FROM inference_attempt WHERE operation_id=$1 AND dispatch_at IS NOT NULL', [A2.operationId]);
  eq(disp.length, 1, 'retire-original-dispatch-count');
  const dispatchAtMs = n(disp[0].ms);
  const cutoffMs = dispatchAtMs + RETIRE_MS;
  ok(Number.isSafeInteger(cutoffMs), 'retire-cutoff-unsafe');
  await assertSettledOnce(ctx, A2, CHARGE);
  await assertLaneQuiescent(ctx, 'retire-settled');
  const stillIn = async (name) => ok((await h.dbNow()) < cutoffMs, name);
  await stillIn('retire-timing-window-crossed-before'); // not a PASS if the real clock already crossed: explicit timing failure
  const prev = await h.scopeState('account', A.accountId);
  await refuseUnchanged(ctx, h, 'account', A.accountId, retireRequest(prev, ['acct-money']), 'unresolved-liability', 'retire-in-window-refusal', A, A2);
  await stillIn('retire-timing-window-crossed-after');

  // 5. Absolute DB cutoff (equality excludes): wait on the actual database clock, then re-check it.
  eq(await h.pollDbClockAtOrAfter(cutoffMs, 20_000), true, 'retire-cutoff-not-reached');
  ok((await h.dbNow()) >= cutoffMs, 'retire-cutoff-recheck');
  // Invalid-history negatives, all quiescent and expired: only the evolution rule can refuse them. No write happens.
  const def = prev.snapshot.definitions[0];
  const equiv = { ...def, id: 'acct-money-r', version: 1 };
  await refuseUnchanged(ctx, h, 'account', A.accountId, { definitions: [{ ...def, version: 3, limit: '140000' }], retired: [] }, 'invalid-history', 'retire-version-skip', A, A2);
  await refuseUnchanged(ctx, h, 'account', A.accountId, { definitions: [{ ...def, version: 2 }], retired: [] }, 'invalid-history', 'retire-version-same-limit', A, A2);
  await refuseUnchanged(ctx, h, 'account', A.accountId, { definitions: [equiv], retired: retireRequest(prev, ['acct-money']).retired }, 'invalid-history', 'retire-same-revision-equivalent', A, A2);
  await refuseUnchanged(ctx, h, 'account', A.accountId, { definitions: [], retired: [{ definition: { ...def, id: 'ghost-money' }, retiredAt: PROPOSED_RETIRED_AT }] }, 'invalid-history', 'retire-invented-marker-existing', A, A2);
  // initial invented marker on an independently fresh scope: no pointer and no revision row may appear
  const freshKey = randomUUID();
  const freshBefore = await h.scopeState('account', freshKey);
  eq([freshBefore.revision, freshBefore.revisions], [null, []], 'retire-fresh-scope-not-fresh');
  expectScopeRefusal(await h.submitScope('account', freshKey, { definitions: [], retired: [{ definition: def, retiredAt: PROPOSED_RETIRED_AT }], expectedRevision: null, revision: 1 }), 'invalid-history', 'retire-invented-marker-initial');
  eq([(await h.scopeState('account', freshKey)).revision, (await h.scopeState('account', freshKey)).revisions], [null, []], 'retire-invented-marker-initial-wrote');

  // 6. Exact retirement through the real operator: previous definition kept, retiredAt stamped by the DATABASE, pointer +1 once.
  const retired = await h.submitScope('account', A.accountId, retireRequest(prev, ['acct-money']));
  eq(retired?.kind, 'ok', 'retire-publish-refused');
  const post = await h.scopeState('account', A.accountId);
  eq([post.revision, post.revisions.length], [prev.revision + 1, prev.revisions.length + 1], 'retire-pointer-not-incremented-once');
  eq(post.snapshot.definitions, [], 'retire-active-remains');
  eq(post.snapshot.retired.length, 1, 'retire-marker-count');
  const marker = post.snapshot.retired[0];
  eqc(marker.definition, def, 'retire-marker-definition-not-exact-previous');
  ok(marker.retiredAt !== PROPOSED_RETIRED_AT, 'retire-client-timestamp-kept');
  eq(marker.retiredAt, new Date(post.effectiveAtMs).toISOString(), 'retire-stamp-not-db-effective-at');
  ok(post.effectiveAtMs >= cutoffMs, 'retire-stamped-before-cutoff');
  eqc(retired.value.retired, [marker], 'retire-receipt-retired-mismatch');
  await assertSettledOnce(ctx, A2, CHARGE); // old charge unchanged: retirement released no liability
  await assertLaneQuiescent(ctx, 'retire-after');

  // 7. Prior marker is permanent: dropped, mutated, same-ID reuse (even after expiry) and invented additions all refuse unchanged.
  const live = await h.scopeState('account', A.accountId);
  await refuseUnchanged(ctx, h, 'account', A.accountId, { definitions: [], retired: [] }, 'invalid-history', 'retire-marker-dropped', A, A2);
  await refuseUnchanged(ctx, h, 'account', A.accountId, { definitions: [], retired: [{ ...marker, retiredAt: '2001-01-01T00:00:00.000Z' }] }, 'invalid-history', 'retire-marker-timestamp-mutated', A, A2);
  await refuseUnchanged(ctx, h, 'account', A.accountId, { definitions: [], retired: [{ ...marker, definition: { ...def, limit: '1' } }] }, 'invalid-history', 'retire-marker-definition-mutated', A, A2);
  await refuseUnchanged(ctx, h, 'account', A.accountId, { definitions: [def], retired: [marker] }, 'invalid-history', 'retire-same-id-reuse-with-marker', A, A2);
  await refuseUnchanged(ctx, h, 'account', A.accountId, { definitions: [def], retired: [] }, 'invalid-history', 'retire-same-id-reuse-dropped-marker', A, A2);
  await refuseUnchanged(ctx, h, 'account', A.accountId, { definitions: [{ ...def, version: 2 }], retired: [marker] }, 'invalid-history', 'retire-same-id-reuse-new-version', A, A2);
  await refuseUnchanged(ctx, h, 'account', A.accountId, { definitions: [], retired: [marker, { definition: { ...def, id: 'ghost-money' }, retiredAt: PROPOSED_RETIRED_AT }] }, 'invalid-history', 'retire-invented-marker-after', A, A2);
  eqc(await h.scopeState('account', A.accountId), live, 'retire-negatives-changed-scope');

  // 8. Equivalent replacement while a FOREIGN operation is open refuses (global guard, though A is expired); then it is legal.
  const B2 = await h.newScenario({ recipeId: 'direct.v1' });
  eq((await h.open(B2)).kind, 'ok', 'retire-replacement-foreign-open');
  await refuseUnchanged(ctx, h, 'account', A.accountId, { definitions: [equiv], retired: [marker] }, 'unresolved-liability', 'retire-replacement-foreign-refusal', A, A2, B2);
  await closeUnused(ctx, h, B2, 'retire-replacement-foreign');
  const replaced = await h.submitScope('account', A.accountId, { definitions: [equiv], retired: [marker] });
  eq(replaced?.kind, 'ok', 'retire-replacement-refused');
  eq(replaced.value.retired, undefined, 'retire-replacement-receipt-retired-present');
  const afterReplace = await h.scopeState('account', A.accountId);
  eqc(afterReplace.snapshot.retired, [marker], 'retire-prior-marker-changed');
  eqc(afterReplace.snapshot.definitions.map((d) => d.id), ['acct-money-r'], 'retire-replacement-active');
  eq(afterReplace.revision, live.revision + 1, 'retire-replacement-pointer');

  // 9. Limit-only revision of the exact new definition while its operation is ACTIVE: no re-check of the old marker's quiescence.
  const A3 = await h.newScenario({ share: A, replaceGrant: true, recipeId: 'direct.v1' });
  eq((await h.open(A3)).kind, 'ok', 'retire-new-id-open');
  ok(n((await ctx.q(`SELECT count(*)::int c FROM inference_operation_window WHERE operation_id=$1 AND scope='account' AND budget_id='acct-money-r'`, [A3.operationId]))[0].c) > 0, 'retire-new-id-not-allocated');
  const bumped = { ...afterReplace.snapshot.definitions[0], version: 2, limit: '140000' };
  const limitOnly = await h.submitScope('account', A.accountId, { definitions: [bumped], retired: [marker] });
  eq(limitOnly?.kind, 'ok', 'retire-limit-only-refused');
  eq(limitOnly.value.retired, undefined, 'retire-limit-only-receipt-retired-present');
  const afterLimit = await h.scopeState('account', A.accountId);
  eq(afterLimit.revision, afterReplace.revision + 1, 'retire-limit-only-pointer');
  eqc(afterLimit.snapshot.retired, [marker], 'retire-limit-only-marker-changed');
  eqc(afterLimit.snapshot.definitions, [bumped], 'retire-limit-only-definition');
  await closeUnused(ctx, h, A3, 'retire-new-id');
  return { retiredIdProof: 'database-proven', foreignOpenRefused: true, platformRetirementRefused: true, settledCurrentRefused: true, absoluteExpiryRetired: true, oldChargeMicrousd: CHARGE, priorMarkerPermanent: true, equivalentGlobalRefused: true, replacementPublished: true, limitOnlyWhileActive: true };
}

async function compositeRollingRetention(ctx, h) {
  const rl = await h.newScenario({ window: { kind: 'rolling', durationSeconds: 1 } });
  await h.open(rl);
  const cut = await h.pollDbClockPast(rl, 1_000, 15_000);
  eq(cut, true, 'rolling-cutoff-not-crossed');
  const rolled = await money(ctx, rl);
  ok(rolled.w.some((x) => n(x.u) > 0 || n(x.p) > 0), 'rolling-unresolved-released');
}
async function twoRoundsOpened(h, s) {
  for (const ordinal of [1, 2]) {
    const a = await h.reserve(s, ordinal);
    await h.dispatch(s, a);
    await h.settle(s, a, { charge: CHARGE, input: 78000, output: 500 });
  }
  return closeTerminal(h, s);
}

async function reservationReplay(ctx, h) {
  // two concurrent opens
  const s = await h.newScenario({});
  const [o1, o2] = await Promise.allSettled([h.open(s), h.open(s, { second: true })]);
  const states = [o1, o2].map((x) => (x.status === 'fulfilled' ? x.value.kind : 'rejected'));
  ok(states.filter((x) => x === 'ok').length >= 1, 'no-open-winner');
  eq(n((await ctx.q('SELECT count(*)::int c FROM inference_operation WHERE id=$1', [s.operationId]))[0].c), 1, 'duplicate-operation');
  eq(n((await money(ctx, s)).f.r), ENVELOPE, 'open-reserve-amount');
  // already reserved: same Activity + same wire -> already-pending (no new row, handle or headroom change)
  const a1 = await h.reserve(s, 1);
  const attemptRows = async () => n((await ctx.q('SELECT count(*)::int c FROM inference_attempt WHERE operation_id=$1', [s.operationId]))[0].c);
  const head1 = await money(ctx, s);
  await expectRefusal(h.reserve(s, 1, { sameActivity: true }), { code: 'already-pending' });
  // distinct Activity before the first tool attempt settles
  await expectRefusal(h.reserve(s, 1, { distinctActivity: true }), { code: 'invalid-state' });
  // existing Activity identity with an altered wire hash
  await expectRefusal(h.reserve(s, 1, { wireMismatch: true }), { code: 'receipt-conflict' });
  eq(await attemptRows(), 1, 'attempt-count');
  eq(await money(ctx, s), head1, 'headroom-changed');
  ok(typeof a1.attemptId === 'string', 'first-attempt-missing');
  // lost reserve COMMIT ACK: durable row but no permit and no POST; disarmed twin commits normally
  const f0 = h.fetchCount();
  const lr = await lostAckPair(ctx, h, {
    name: 'reserve-lost',
    act: async (s, st, o) => { await h.open(s, { custody: o.custody }); return h.reserve(s, 1, { custody: o.custody, arm: o.arm }); },
    replay: (s, st, fresh) => h.reserve(s, 1, { custody: fresh }),
    expectReplay: expectAlreadyPending('reserve-lost'),
  });
  eq(h.fetchCount(), f0, 'fetch-after-lost-reserve');
  eq(lr.armed.d.attempts.map((x) => x.state), ['reserved'], 'reserve-not-durable');
}

async function dispatchLostArmed(ctx, h) {
  const f0 = h.fetchCount();
  const armed = await lostArmed(ctx, h, {
    name: 'dispatch-lost',
    act: async (s, st, o) => { await h.open(s, { custody: o.custody }); const a2 = await h.reserve(s, 1, { custody: o.custody }); return h.dispatch(s, a2, o); },
    replay: (s, st, fresh) => h.reserve(s, 1, { custody: fresh }),
    expectReplay: expectAlreadyPending('dispatch-lost'),
  });
  eq(armed.d.attempts.map((x) => [x.state, x.d]), [['dispatched', true]], 'dispatch-not-durable');
  eq(h.fetchCount(), f0, 'fetch-after-lost-dispatch');
  ok(armed.d.money.w.some((x) => n(x.p) > 0 || n(x.u) > 0), 'dispatch-lost-exposure-not-retained');
  // terminal in its fixture: the retained exposure is never closed, released or reset
  return { durable: norm(armed.d) };
}

async function dispatchLostControl(ctx, h, deps, prior) {
  const control = await lostControl(ctx, h, {
    name: 'dispatch-lost-control',
    act: async (s, st, o) => { await h.open(s, { custody: o.custody }); const a2 = await h.reserve(s, 1, { custody: o.custody }); return h.dispatch(s, a2, o); },
  });
  ok(control.out.result?.permit, 'control-dispatch-not-successful'); // success is required, not merely no exception
  eq(control.d.attempts.map((x) => [x.state, x.d]), [['dispatched', true]], 'control-dispatch-not-durable');
  // compare BEFORE any cleanup closure: normalized durable accounting/attempt snapshot equals the armed segment's
  eq(norm(control.d), prior['dispatch-lost-armed']?.durable, 'dispatch-lost-durable-differs-from-control');
  return { compared: true };
}

async function dispatchAuthorityRaces(ctx, h) {
  // confirmed permit then exactly one POST
  const sp = await h.newScenario({});
  await h.open(sp);
  const ap = await h.reserve(sp, 1);
  const fp = h.fetchCount();
  const permit = await h.dispatch(sp, ap);
  eq(h.fetchCount(), fp, 'fetch-before-confirm');
  await h.post(sp, permit);
  eq(h.fetchCount(), fp + 1, 'post-count');
  await expectRefusal(h.post(sp, permit), { code: 'invalid-binding' }); // consumed permit
  eq(h.fetchCount(), fp + 1, 'second-post');
  eq((await h.settle(sp, ap, { charge: CHARGE, input: 78000, output: 500 })).kind, 'ok', 'confirmed-permit-settle'); // settled: closable before the next admission
  // stop / grant / scope revocation races with expected prior version
  // protective account stop is applied last: it is terminal for that account and never cleared
  for (const kind of ['grant-revoke', 'scope-revoke', 'stop']) {
    const sx = await h.newScenario({});
    await h.open(sx);
    const ax = await h.reserve(sx, 1);
    await h.mutateAuthorityUnderLock(sx, kind);
    const before = h.fetchCount();
    await expectRefusal(h.dispatch(sx, ax), { code: { stop: ['stopped'], 'grant-revoke': ['not-authorized', 'authority-drift'], 'scope-revoke': ['insufficient-allowance'] }[kind] });
    eq(h.fetchCount(), before, `${kind}-fetch`);
  }
  // close/dispatch both winner orders: observed contention (holder paused on the real lock, loser seen ungranted in pg_locks)
  const raceReceipts = [];
  for (const order of ['close-first', 'dispatch-first']) {
    const sc = await h.newScenario({});
    const baseline = await money(ctx, sc); // pre-open, pre-reserve account/run reserve
    await h.open(sc);
    const r = await h.raceCloseDispatch(sc, order);
    eq([r.race.waiterObserved, r.race.winnerPid !== r.race.loserPid, r.race.grantEvents.length >= 2], [true, true, true], `${order}-contention-not-observed`);
    eq(r.closeRequest.expectedRevision, n(r.pre.op.rev), `${order}-close-request-not-pre-captured`);
    ok(r.race.grantEvents.filter((e) => e.pid === r.race.loserPid).every((e) => e.seq > r.race.gateSeq), `${order}-loser-granted-before-winner-gate`);
    ok(n(r.post.op.rev) > n(r.pre.op.rev), `${order}-no-committed-revision`);
    if (order === 'close-first') {
      eq(r.close.kind, 'ok', 'close-first-close');
      eq([r.dispatch.kind, r.dispatch.code], ['refused', 'already-closed'], 'close-first-dispatch'); // dispatch.ts:789
      eq([r.post.op.state, r.post.at.state, r.post.at.dispatched], ['closed', 'unsent', false], 'close-first-state');
      eq([r.fetches, r.permitsMinted], [0, 0], 'close-first-send');
      eq([r.post.f.r, r.post.r.r], [baseline.f.r, baseline.r.r], 'close-first-reserve-not-released');
      const m = await money(ctx, sc);
      ok(m.w.length > 0 && m.w.every((x) => n(x.p) === 0 && n(x.u) === 0 && n(x.a) === 0) && m.w.some((x) => n(x.rel) > 0), 'close-first-windows-not-released');
    } else {
      eq([r.dispatch.kind], ['ok'], 'dispatch-first-dispatch');
      eq(r.permitsMinted, 1, 'dispatch-first-permit');
      eq([r.close.kind, r.close.code], ['refused', 'conflict'], 'dispatch-first-stale-close'); // recovery.ts:695
      eq([r.post.op.state, r.post.at.state, r.post.at.dispatched], ['open', 'dispatched', true], 'dispatch-first-state');
      // separate current-revision close with valid fixture terminal evidence: liability retained, nothing released
      await expectRefusal(h.closeOperation(sc, { reason: 'terminal' }), { code: 'unresolved-liability' }); // recovery.ts:711
      const after = await h.raceState(sc, r.attempt);
      eq(after, r.post, 'dispatch-first-retention-changed');
      ok(after.op.state !== 'closed' && n(after.op.p) > 0, 'dispatch-first-unsafe-release');
    }
    // retry after either outcome mints no second permit (handle already consumed by its own custody instance)
    await expectRefusal(h.dispatch(sc, r.attempt), { code: 'invalid-binding' });
    eq((await durable(ctx, sc)).attempts.filter((x) => x.d).length, order === 'close-first' ? 0 : 1, `${order}-permit-count`);
    eq(r.fetches, 0, `${order}-fetch`);
    raceReceipts.push({ order, winnerPid: r.race.winnerPid, waiterObserved: r.race.waiterObserved, grantEvents: r.race.grantEvents });
  }
  eq(n((await ctx.q('SELECT count(*)::int c FROM inference_attempt a JOIN inference_operation o ON o.id=a.operation_id WHERE o.state=\'closed\' AND a.state IN (\'dispatched\',\'uncertain\') AND o.pending_microusd=0')) [0].c), 0, 'closed-with-unresolved-attempt-released');
  return { contention: raceReceipts };
}
const claimsOf = async (ctx, ext) => n((await ctx.q(`SELECT count(*)::int c FROM inference_generation_claim WHERE external_generation_id=$1`, [Buffer.from(ext, 'utf8')]))[0].c);
const SETTLE_ARGS = { charge: CHARGE, input: 78000, output: 500 };

async function claimsSameIssuer(ctx, h) {
  // ordinary original claim -> exact same-attempt duplicate -> real terminal closure of the settled original -> different-attempt collision LAST
  const { s, a } = await one(h);
  const r1 = await h.settle(s, a, { ...SETTLE_ARGS, externalId: 'gen-dup-1' });
  eq(r1.kind, 'ok', 'settle-failed');
  eq(await claimsOf(ctx, 'gen-dup-1'), 1, 'claim-not-unique');
  const r1b = await h.settle(s, a, { ...SETTLE_ARGS, externalId: 'gen-dup-1' });
  eq(r1b.kind, 'ok', 'exact-duplicate-refused');
  eq(n((await money(ctx, s)).f.s), CHARGE, 'duplicate-debit');
  eq((await closeTerminal(h, s)).kind, 'ok', 'original-close-failed');
  const rowsBefore = await claimRows(ctx, 'gen-dup-1');
  eq(rowsBefore.length, 1, 'original-claim-missing');
  const two = await one(h);
  const conflict = await h.settle(two.s, two.a, { ...SETTLE_ARGS, externalId: 'gen-dup-1' });
  await assertHeldCollision(ctx, two, conflict, { rowsBefore, ext: 'gen-dup-1' });
  eq(await claimsOf(ctx, 'gen-dup-1'), 1, 'collision-second-claim');
}

async function claimsLegacyCollision(ctx, h) {
  // the colliding generic attempt follows the REAL historical activation/import performed by the first scenario of this fixture
  const first = await h.newScenario({});
  const legacy = await ctx.q(`SELECT convert_from(external_generation_id,'UTF8') ext FROM inference_generation_claim WHERE legacy_attempt_id IS NOT NULL LIMIT 1`);
  ok(legacy.length === 1, 'historical-claim-missing'); // absence is a failure, never a skipped conditional
  const rowsBefore = await claimRows(ctx, legacy[0].ext);
  ok(rowsBefore.length === 1 && rowsBefore[0].l !== null && rowsBefore[0].a === null, 'historical-claim-shape');
  await h.open(first);
  const a = await h.reserve(first, 1); await h.dispatch(first, a);
  const lr = await h.settle(first, a, { ...SETTLE_ARGS, externalId: legacy[0].ext });
  await assertHeldCollision(ctx, { s: first, a }, lr, { rowsBefore, ext: legacy[0].ext });
}

async function claimsIssuerNamespaces(ctx, h) {
  // ordinary real-normalizer claim for the selected generation id, real terminal closure, ordinary rotation, real terminal closure
  const { s, a } = await one(h);
  eq((await h.settle(s, a, { ...SETTLE_ARGS, externalId: 'gen-dup-1' })).kind, 'ok', 'ordinary-claim');
  eq((await closeTerminal(h, s)).kind, 'ok', 'ordinary-close');
  const rot = await one(h);
  eq((await h.settle(rot.s, rot.a, { ...SETTLE_ARGS, externalId: 'gen-rot-2' })).kind, 'ok', 'rotation');
  eq((await closeTerminal(h, rot.s)).kind, 'ok', 'rotation-close');
  // every ordinary operation is closed before harness ownership switches; the synthetic harness shares the SAME owned database
  eq(n((await ctx.q(`SELECT count(*)::int c FROM inference_operation WHERE state IN ('open','held','uncertain')`))[0].c), 0, 'ordinary-lane-not-free');
  const sh = await syntheticIssuerHarness({ fetchCounter: h.fetchCounter })(ctx);
  const synOne = async () => { const sc = await sh.newScenario({}); await sh.open(sc); const at = await sh.reserve(sc, 1); await sh.dispatch(sc, at); return { s: sc, a: at }; };
  const sa = await synOne();
  eq((await sh.settle(sa.s, sa.a, { externalId: 'gen-dup-1' })).kind, 'ok', 'distinct-issuer');
  eq(await claimsOf(ctx, 'gen-dup-1'), 2, 'distinct-issuer-not-distinct-claim');
  await sh.declareSyntheticTerminal(sa.s);
  eq((await sh.closeOperation(sa.s, { reason: 'terminal' })).kind, 'ok', 'synthetic-close'); // closed through its OWN harness
  const rowsBefore = await claimRows(ctx, 'gen-dup-1');
  eq(rowsBefore.length, 2, 'issuer-claims-before');
  const sb = await synOne();
  const sbr = await sh.settle(sb.s, sb.a, { externalId: 'gen-dup-1' });
  await assertHeldCollision(ctx, sb, sbr, { rowsBefore, ext: 'gen-dup-1' });
  eq(await claimsOf(ctx, 'gen-dup-1'), 2, 'same-issuer-second-claim');
  await sh.dispose();
  return { synthetic: true, issuer: 'fixture-issuer-b', claimUniquenessOnly: true };
}

async function claimsSettlementReplay(ctx, h) {
  // lost settlement ACK: durable settlement, fresh-custody replay returns the exact stored result, then the disarmed twin settles normally
  const lsx = await lostAckPair(ctx, h, {
    name: 'settle-lost',
    act: async (s, st, o) => {
      await h.open(s, { custody: o.custody });
      const la = await h.reserve(s, 1, { custody: o.custody });
      await h.dispatch(s, la); await h.post(s, la);
      st.a = la; st.ext = `gen-lost-${s.operationId.slice(0, 8)}`;
      return h.settle(s, la, { ...SETTLE_ARGS, externalId: st.ext, arm: o.arm });
    },
    replay: (s, st, fresh) => h.settle(s, st.a, { custody: fresh, ...SETTLE_ARGS, externalId: st.ext }),
    expectReplay: (r) => ok(!r.threw && r.value?.kind === 'ok' && r.value.value?.outcome === 'delivered', 'settle-replay-not-stored-result'),
  });
  eq(lsx.armed.d.attempts.map((x) => x.state), ['settled'], 'settle-not-durable');
  eq(n(lsx.armed.d.money.f.s), CHARGE, 'settle-durable-debit');
  // known-invalid content with a known charge: failed-known-usage, exact charge, no delivered result
  const inv = await one(h);
  const ir = await h.settle(inv.s, inv.a, { ...SETTLE_ARGS, externalId: 'gen-inv-5', invalidContent: true });
  eq([ir.kind, ir.value?.outcome, ir.value?.code], ['ok', 'failed-known-usage', 'provider-invalid'], 'invalid-not-failed-known-usage');
  const im = await money(ctx, inv.s);
  eq([n(im.f.s), n(im.r.s)], [CHARGE, CHARGE], 'invalid-charge');
  const irow = (await ctx.q('SELECT state, outcome, (result IS NULL) AS no_result FROM inference_attempt WHERE id=$1', [inv.a.attemptId]))[0];
  eq([irow.state, irow.outcome, irow.no_result], ['settled', 'failed-known-usage', true], 'invalid-delivered-result');
  // nonvacuous canary: it was in the exact source response, and is in no persisted attempt/claim/operation/receipt row
  await assertCanaryAbsent(ctx, h);
  // the held operation has a settled known charge and no liability: closed through the real port before the final scenario
  await h.releaseLane();
  // unknown/missing metering stops funding and lane and retains liability (LAST in this fixture; nothing is cleared or re-admitted)
  const miss = await one(h);
  const mr = await h.settle(miss.s, miss.a, { missingMetering: true });
  eq([mr.kind, mr.value?.outcome, mr.value?.code], ['ok', 'uncertain', 'provider-unknown'], 'missing-not-uncertain');
  eq((await ctx.q('SELECT state FROM inference_attempt WHERE id=$1', [miss.a.attemptId]))[0].state, 'uncertain', 'missing-not-durable-uncertain');
  const mm = await money(ctx, miss.s);
  ok(mm.w.every((x) => n(x.a) === 0 && n(x.rel) === 0) && mm.w.some((x) => n(x.p) > 0 || n(x.u) > 0), 'missing-released');
  eq(n(mm.f.s), 0, 'missing-debited');
  eq(await stopsOf(ctx, miss.s), { funding: true, lane: true }, 'unknown-metering-not-stopped');
  return { canaryInSource: true, canaryPersisted: false };
}

async function claimsReconciliation(ctx, h) {
  // the wrong operation identity is an ALREADY COMPLETED operation of this fixture, created and closed FIRST (production matches attempt id AND operation id)
  const wa = await one(h);
  eq((await h.settle(wa.s, wa.a, { ...SETTLE_ARGS, externalId: 'gen-wrong-op-1' })).kind, 'ok', 'wrong-op-settle');
  eq((await closeTerminal(h, wa.s)).kind, 'ok', 'wrong-op-close');
  // target: opened and dispatched; incomplete metering with an explicit stable external generation id
  const rc = await one(h);
  const rcExt = 'gen-rec-1';
  const held = await h.settle(rc.s, rc.a, { partial: true, externalId: rcExt });
  eq([held.kind, held.value?.outcome, held.value?.code], ['ok', 'uncertain', 'provider-unknown'], 'reconcile-setup-not-uncertain');
  eq(await stopsOf(ctx, rc.s), { funding: true, lane: true }, 'reconcile-setup-not-stopped');
  // a direct finish on the already uncertain attempt refuses; compatible metering recovers only through the real lookup path
  await expectRefusal(h.settle(rc.s, rc.a, { ...SETTLE_ARGS, externalId: rcExt }), { code: 'unresolved-liability' });
  const rcState = async () => ({ at: (await ctx.q('SELECT state, revision::text rev FROM inference_attempt WHERE id=$1', [rc.a.attemptId]))[0], m: await money(ctx, rc.s) });
  const rcBefore = await rcState();
  eq(rcBefore.at.state, 'uncertain', 'reconcile-setup-state');
  const refuseRc = async (name, scenario, input, requests) => {
    const out = await h.reconcileViaLookup(scenario, { attemptId: rc.a.attemptId, externalId: rcExt, ...input });
    eq([out.result.kind, out.result.code], ['refused', 'unresolved-liability'], `reconcile-${name}`); // recovery.ts:1069/1177-1190 and lookup-refused catch
    eq(out.requests.length, requests, `reconcile-${name}-transport`);
    eq(await rcState(), rcBefore, `reconcile-${name}-settled`);
  };
  await refuseRc('wrong-operation', wa.s, {}, 0); // completed operation identity: refused before any lookup
  await refuseRc('wrong-generation', rc.s, { response: { status: 200, text: synthesizeLookupBody({ id: 'gen-other-1' }) } }, 1);
  await refuseRc('wrong-model', rc.s, { response: { status: 200, text: synthesizeLookupBody({ id: rcExt, model: 'openai/other-model' }) } }, 1);
  await refuseRc('wrong-provider', rc.s, { response: { status: 200, text: synthesizeLookupBody({ id: rcExt, provider: 'OtherProvider' }) } }, 1);
  await refuseRc('oversize', rc.s, { response: { status: 200, text: 'x'.repeat(70_000) } }, 1);
  await refuseRc('non-200', rc.s, { response: { status: 503, text: '{}' } }, 1);
  const good = await h.reconcileViaLookup(rc.s, { attemptId: rc.a.attemptId, externalId: rcExt, charge: CHARGE });
  eq([good.result.kind, good.result.value?.outcome], ['ok', 'failed-known-usage'], 'reconcile-positive');
  eq(good.requests.length, 1, 'reconcile-positive-transport');
  ok(good.requests[0].includes(`id=${rcExt}`), 'reconcile-positive-url');
  const rcAfter = await rcState();
  eq([rcAfter.at.state, n(rcAfter.m.f.s), n(rcAfter.m.r.s)], ['settled', CHARGE, CHARGE], 'reconcile-positive-settlement'); // exact debit
  const row = (await ctx.q('SELECT outcome, (result IS NULL) AS no_result FROM inference_attempt WHERE id=$1', [rc.a.attemptId]))[0];
  eq([row.outcome, row.no_result], ['failed-known-usage', true], 'reconcile-delivered-result');
  const again = await h.reconcileViaLookup(rc.s, { attemptId: rc.a.attemptId, externalId: rcExt, charge: CHARGE });
  eq([again.result.kind, again.result.code], ['refused', 'unresolved-liability'], 'reconcile-duplicate');
  eq(n((await money(ctx, rc.s)).f.s), CHARGE, 'reconcile-duplicate-debit');
  // the stops are NOT cleared and no other admission is attempted afterwards
  eq(await stopsOf(ctx, rc.s), { funding: true, lane: true }, 'reconcile-stop-cleared');
  return { reconciled: 'failed-known-usage', debit: CHARGE };
}

async function claimsOverrun(ctx, h) {
  // overrun: 21000 > 19815 preserved, held / stopped (isolated: the stop and held exposure end this fixture)
  const ov = await one(h);
  await h.settle(ov.s, ov.a, { charge: 21000, input: 78000, output: 500, externalId: 'gen-over-6' });
  eq(n((await money(ctx, ov.s)).f.s), 21000, 'overrun-amount');
  eq((await ctx.q('SELECT (stopped OR EXISTS (SELECT 1 FROM inference_paid_lane WHERE stopped)) AS s FROM storyteller_funding WHERE id=$1', [ov.s.accountId]))[0].s, true, 'overrun-not-stopped');
}
async function legacyRetainedReceiptModes(ctx, h) {
  // IF-E1-17 T04: every frozen-mapping entry runs its real compiled entrypoint under the statement recorder, in two lane modes with
  // the same census: new-exclusive, and disabled with the historical activation receipt RETAINED (never erased or rewritten).
  const receipts = []; const passes = {};
  for (const pass of ['new-exclusive', 'disabled-retained-receipt']) {
    const seen = [];
    for await (const r of h.legacyExclusionEntries(pass)) {
      ok(r.refusalOk === true, `entry-${r.id}-refusal-${pass}`);
      ok(r.probesOk === true, `entry-${r.id}-probes-${pass}`);
      if (r.row !== 20) ok(Number.isInteger(r.fetchBefore), `entry-${r.id}-fetch-evidence-${pass}`);
      eq(r.fetchAfter, r.fetchBefore, `entry-${r.id}-fetch-${pass}`); // counter captured BEFORE the entry was invoked
      seen.push({ id: r.id, row: r.row, category: r.category, statements: r.statements, refusalOk: r.refusalOk, probesOk: r.probesOk, pass });
    }
    const covered = (c) => seen.filter((r) => r.category === c).length;
    eq([covered('A'), covered('B'), covered('covered')], [18, 5, 1], `entry-category-counts-${pass}`);
    passes[pass] = seen.map((r) => r.id);
    receipts.push(...seen);
  }
  eq(passes['new-exclusive'], passes['disabled-retained-receipt'], 'pass-entry-census');
  eq((await ctx.q(`SELECT activation_receipt IS NOT NULL a FROM inference_paid_lane WHERE id='primary'`))[0].a, true, 'activation-receipt-erased');
  eq((await ctx.q('SELECT reserved_microusd::text r FROM storyteller_funding WHERE reserved_microusd = 5000')).length >= 1, true, 'chamber-reserve-5000');
  // Retained claim census only (one imported claim row exists for the 400 microusd legacy attempt). This is NOT quota proof: the
  // threshold proof that the original fact is counted exactly once is historical-import/history-projection.
  eq(await h.retainedClaimCensus(), 1, 'retained-claim-census');
  return { entries: receipts.map((r) => ({ id: r.id, pass: r.pass, category: r.category })) };
}

async function legacyPristineCutoverNegatives(ctx, h) {
  // independently owned NEVER-activated fixture: the lane is pristine (disabled, stopped, no receipt) and must stay exactly so
  const pristine = (await ctx.q(`SELECT to_jsonb(l) r FROM inference_paid_lane l WHERE id='primary'`))[0].r;
  eq([pristine.mode, pristine.stopped, pristine.activation_receipt], ['disabled', true, null], 'fixture-not-pristine');
  await h.planLegacy(); // the actual fixture historical witness BEFORE any fault is planted (read-only plan)
  const rowsBefore = await snapshotLegacyRows(ctx.q);
  // actual old paid/uncertain attempt blocks cutover; unknown provenance never no-usage; no mode on partial evidence
  const blocked = await h.cutoverWithUnresolvedLegacy();
  eq([blocked.refused, blocked.lane.mode], [true, 'disabled'], 'unresolved-legacy-cutover');
  const unknown = await h.cutoverWithUnknownProvenance();
  eq([unknown.refused, unknown.treatedAsNoUsage], [true, false], 'unknown-provenance');
  const marker = await h.cutoverWithMarkerOnlyOrContradictory();
  eq([marker.refused, marker.lane.mode], [true, 'disabled'], 'marker-only-positive');
  eq(await snapshotLegacyRows(ctx.q), rowsBefore, 'legacy-rows-not-restored');
  eq((await ctx.q(`SELECT to_jsonb(l) r FROM inference_paid_lane l WHERE id='primary'`))[0].r, pristine, 'pristine-lane-changed');
}
const durableNoUnsafeRelease = async (ctx, s) => {
  const d = await durable(ctx, s);
  ok(d.op.state !== 'closed' && (n(d.op.p) > 0 || n(d.op.u) > 0), 'retained-exposure-released');
  return d;
};

async function crashSafeRecovery(ctx, h) {
  // after-open: no previous attempt, so the replacement's first invocation is LEGITIMATE: one envelope, one authorized first send,
  // then ordinary settlement and closure
  const so = await h.newScenario({});
  const f0 = h.fetchCount();
  const ao = await h.runToPointAndReplace(so, 'after-open');
  eq([ao.operations, ao.attempts], [1, 1], 'after-open-envelope');
  ok(ao.firstInvocation === true && ao.handleMinted === true && ao.refusal === null && ao.terminal === null, 'after-open-first-handle');
  eq([ao.replacementSends, h.fetchCount() - f0], [1, 1], 'after-open-first-send');
  eq(ao.settledAndClosed, true, 'after-open-settle-close');
  // already reserved / settled attempts never mint a replacement send handle
  for (const point of ['reserved-child', 'settlement-before-close']) {
    const s = await h.newScenario({});
    const f = h.fetchCount();
    const out = await h.runToPointAndReplace(s, point);
    eq([out.handleMinted, out.replacementSends, out.attempts], [false, 0, 1], `${point}-replacement`);
    if (point === 'reserved-child') eq([out.refusal, out.terminal], ['already-pending', null], `${point}-expected-refusal`);
    else eq([out.refusal, out.terminal], [null, { kind: 'terminal', outcome: 'delivered' }], `${point}-stored-terminal`); // exact stored terminal result
    eq(h.fetchCount() - f, point === 'settlement-before-close' ? 1 : 0, `${point}-resend`);
  }
  // lost close COMMIT ACK: durable close, disarmed twin closes normally, fresh-custody idempotent reread
  const lcx = await lostAckPair(ctx, h, {
    name: 'close-lost',
    act: async (s, st, o) => { await twoRoundsNoClose(h, s); await h.declareSyntheticTerminal(s); return h.closeOperation(s, { custody: o.custody, arm: o.arm, reason: 'terminal' }); },
    replay: (s, st, fresh) => h.closeOperation(s, { custody: fresh, reason: 'terminal', repeat: true }),
    expectReplay: (r) => ok(!r.threw && r.value?.kind === 'ok', 'close-replay-not-stored-receipt'),
  });
  eq(lcx.armed.d.op.state, 'closed', 'close-not-durable');
  await assertSettledOnce(ctx, lcx.armed.s);
  // deadline close: releases only proven-unused; unresolved retains liability across deadline/terminal
  const sd = await h.newScenario({ deadlineMs: 2000 });
  await h.open(sd);
  const unused = await h.reserve(sd, 1);
  await h.pollDbClockPast(sd, 2000, 15_000);
  const dc = await h.closeOperation(sd, { reason: 'deadline' });
  eq(dc.kind, 'ok', 'deadline-close');
  const sdw = await money(ctx, sd);
  ok(sdw.w.length > 0 && sdw.w.every((x) => n(x.p) === 0 && n(x.a) === 0), 'proven-unused-not-released');
  eq((await ctx.q('SELECT count(*)::int c FROM inference_attempt WHERE id=$1', [unused.attemptId]))[0].c, 1, 'unused-attempt-missing');
  // cancellation during transport: known usage settles, unknown is not success
  const cn = await h.cancelDuringTransport({ known: true });
  eq(cn.settled, true, 'cancel-known-not-settled');
  // close custody negatives: undeclared terminal, wrong tuple, early deadline
  const sn = await h.newScenario({});
  await h.open(sn);
  await expectRefusal(h.closeOperation(sn, { reason: 'terminal' }), { code: 'not-terminal' });
  await h.declareSyntheticTerminal({ native: { ...sn.native, runNativeId: `${sn.native.runNativeId}-other` } });
  await expectRefusal(h.closeOperation(sn, { reason: 'terminal' }), { code: 'not-terminal' });
  await expectRefusal(h.closeOperation(sn, { reason: 'deadline' }), { code: ['deadline', 'invalid-state'] });
  await h.stopAndDrain();
}

const retainedPoint = (point, sends) => async (ctx, h) => {
  const s = await h.newScenario({});
  const f0 = h.fetchCount();
  const out = await h.runToPointAndReplace(s, point);
  eq([out.handleMinted, out.replacementSends, out.attempts, out.operations, out.refusal, out.terminal], [false, 0, 1, 1, 'already-pending', null], `${point}-replacement`);
  eq(h.fetchCount() - f0, sends, `${point}-original-sends`);
  const d = await durableNoUnsafeRelease(ctx, s);
  eq(await durable(ctx, s), d, `${point}-durable-changed`); // nothing released before fixture disposal
  if (point === 'response-before-settle') eq(out.observedKind, 'known-valid', 'normalized-observation');
  return { durable: norm(d) };
};
const crashDispatchBeforePost = retainedPoint('dispatch-before-post', 0);
const crashDispatchAfterPost = retainedPoint('dispatch-after-post', 1);
const crashResponseBeforeSettle = retainedPoint('response-before-settle', 1);

async function crashDeadlineHeld(ctx, h) {
  const su = await h.newScenario({ deadlineMs: 2000 });
  await h.open(su);
  const ua = await h.reserve(su, 1);
  await h.dispatch(su, ua);
  await h.pollDbClockPast(su, 2000, 15_000);
  await h.closeOperation(su, { reason: 'deadline' });
  const hold = await money(ctx, su);
  ok(hold.w.some((x) => n(x.p) > 0 || n(x.u) > 0), 'unresolved-released-at-deadline');
  const termTry = await closeTerminal(h, su).catch((e) => e?.custody ?? { kind: 'threw' });
  ok(termTry.kind !== 'ok', 'unresolved-closed-at-terminal');
  ok((await money(ctx, su)).w.some((x) => n(x.p) > 0 || n(x.u) > 0), 'unresolved-released-at-terminal');
  const d = await durableNoUnsafeRelease(ctx, su);
  return { durable: norm(d) };
}

async function crashCancelUnknown(ctx, h) {
  const cu = await h.cancelDuringTransport({ known: false });
  eq(cu.success, false, 'cancel-unknown-success');
  ok(cu.unresolvedRetained === true, 'cancel-unknown-released');
}

async function twoRoundsNoClose(h, s) {
  await h.open(s);
  for (const ordinal of [1, 2]) {
    const a = await h.reserve(s, ordinal);
    await h.dispatch(s, a);
    await h.settle(s, a, { charge: CHARGE, input: 78000, output: 500 });
  }
}

const wrap = (fn) => (deps) => async (ctx, _ctl, prior = {}) => {
  if (typeof deps?.harness !== 'function') throw fail('adapter-missing');
  if (!ctx || typeof ctx.q !== 'function' || ctx.owned === undefined) throw fail('fixture-not-admitted');
  ctx.checkpoint?.();
  const h = await deps.harness(ctx);
  ctx.checkpoint?.();
  return fn(ctx, h, deps, prior);
};

/** Frozen segment partition: ordered named fixture segments per public group id (mirrors qualify.mjs SQL_SEGMENT_IDS). */
const GROUPS = [
  ['migrations-roles', [['roles', migrationsRoles]]],
  ['historical-import', [['historical-import', historicalImport], ['history-projection', historyProjection]]],
  ['composite-budgets', [['account-evolution', compositeAccountEvolution], ['shared-platform', compositeSharedPlatform], ['scope-and-rollback', compositeScopeAndRollback], ['rolling-retention', compositeRollingRetention]]],
  ['reservation-dispatch', [['reservation-replay', reservationReplay], ['dispatch-lost-armed', dispatchLostArmed], ['dispatch-lost-control', dispatchLostControl], ['dispatch-authority-races', dispatchAuthorityRaces]]],
  ['settlement-claims', [['same-issuer', claimsSameIssuer], ['legacy-collision', claimsLegacyCollision], ['issuer-namespaces', claimsIssuerNamespaces], ['settlement-replay', claimsSettlementReplay], ['reconciliation', claimsReconciliation], ['overrun', claimsOverrun]]],
  ['legacy-exclusion', [['retained-receipt-modes', legacyRetainedReceiptModes], ['pristine-cutover-negatives', legacyPristineCutoverNegatives]]],
  ['sql-crash-deadline', [['safe-recovery', crashSafeRecovery], ['dispatch-before-post', crashDispatchBeforePost], ['dispatch-after-post', crashDispatchAfterPost], ['response-before-settle', crashResponseBeforeSettle], ['deadline-held', crashDeadlineHeld], ['cancel-unknown', crashCancelUnknown]]],
];

export function createSqlCases(deps) {
  return Object.freeze(GROUPS.map(([id, segments]) => Object.freeze({ id, segments: Object.freeze(segments.map(([segId, fn]) => Object.freeze({ id: segId, run: wrap(fn)(deps) }))) })));
}

export { createFaultDatabase, twoRounds, retirementIntegrity };
