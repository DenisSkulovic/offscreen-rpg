// IF-E1-16 T02: SQL case groups. Inert on import; run(ctx) is callable only with an
// admitted fixture (ctx = createFixtureDb result). All custody/fetch/clock access goes
// through deps.harness(ctx), an injected adapter (contract documented in the T02 receipt).
import { createFaultDatabase, activateHistoricalFixture, snapshotLegacyRows, RUNTIME_ROLE, OPERATOR_ROLE } from './fixture-db.mjs';

const fail = (code) => Object.assign(new Error(code), { code });
const eq = (a, b, code) => {
  if (JSON.stringify(a, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)) !==
      JSON.stringify(b, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))) throw fail(code);
};
const ok = (c, code) => { if (!c) throw fail(code); };
const n = (v) => Number(v);
const rejects = async (p, code) => { try { await p; } catch { return; } throw fail(code); };
const refusedOrThrows = async (p, code) => {
  try { const r = await p; ok(r && (r.kind === 'refused' || r.kind === 'unknown'), code); } catch (e) { if (e?.code === code) throw e; }
};

const ENVELOPE = 39630;
const CHARGE = 12000;
const SETTLED = 24000;
const REQUIRED_TABLES = [
  'inference_paid_lane', 'inference_operation', 'inference_attempt', 'inference_operation_window',
  'inference_usage_allocation', 'inference_generation_claim', 'inference_grant_binding',
  'usage_budget_scope_current', 'usage_budget_scope_revision',
];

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
  return h.close(s, { reason: 'terminal', ...opts });
};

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
  await rejects(h.asRole(RUNTIME_ROLE, `UPDATE inference_paid_lane SET mode='new-exclusive'`), 'runtime-mode-write');
  await rejects(h.asRole(OPERATOR_ROLE, `UPDATE inference_paid_lane SET activation_receipt='{}'::jsonb`), 'operator-receipt-write');
  await rejects(h.asRole(RUNTIME_ROLE, `INSERT INTO inference_grant_binding (operation_id) VALUES (gen_random_uuid())`), 'runtime-binding-insert');
  await rejects(h.asRole(RUNTIME_ROLE, `UPDATE storyteller_current_owner_grant SET enabled=false`), 'runtime-grant-update');
  const ports = await h.ports();
  ok(typeof ports.operator.publishScopeSnapshot === 'function' && typeof ports.operator.bindGrant === 'function' && typeof ports.operator.authorizeDispatch !== 'function' && typeof ports.operator.reserveAttempt !== 'function' && typeof ports.operator.openOperation !== 'function', 'operator-has-runtime-port');
  ok(typeof ports.runtime.authorizeDispatch === 'function' && typeof ports.runtime.publishScopeSnapshot !== 'function' && typeof ports.runtime.bindGrant !== 'function', 'runtime-has-operator-port');
  await rejects(h.wrongRoleOrDatabase(), 'wrong-target-accepted');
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
  await rejects(activateHistoricalFixture({ ...common, failAfterClaims: true }), 'fail-after-claims-accepted');
  await assertDisabledClean('fail-after-claims');
  // not an owned object / forged JSON
  await rejects(activateHistoricalFixture({ ...common, owned: { ...ctx.owned } }), 'forged-owned-accepted');
  // stale plan after altered original row (explicit planted fault, journaled)
  const planted = await h.plantAlteredOriginal();
  await rejects(activateHistoricalFixture(common), 'stale-plan-accepted');
  await h.restoreOriginal(planted);
  await assertDisabledClean('stale');
  // conflicting owner claim made by a real conflicting claim row (not preseeded collision substitute)
  const conflict = await h.plantConflictingClaim();
  await rejects(activateHistoricalFixture(common), 'conflict-accepted');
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
  await rejects(activateHistoricalFixture(common), 'reactivation-accepted');
  // generic settled candidate with same issuer/id conflicts, holds, no double debit
  const collision = await h.settleCollidingCandidate(plan.claimAdditions[0]);
  eq(collision.claimPreserved, true, 'collision-claim-lost');
  eq(collision.held, true, 'collision-not-held');
  eq(n((await ctx.q('SELECT count(*)::int c FROM inference_generation_claim WHERE legacy_attempt_id=$1', [plan.claimAdditions[0].legacyAttemptId]))[0].c), 1, 'collision-claim-count');
  eq(collision.newDebitMicrousd, 0, 'collision-double-debit');
}

async function compositeBudgets(ctx, h) {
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
  await refusedOrThrows(h.close(s, { reason: 'terminal' }), 'second-close');
  await assertSettledOnce(ctx, s);
  // replacement grant two-round 39630 denied (26000 remains in account window)
  const s2 = await h.newScenario({ share: s, replaceGrant: true });
  await refusedOrThrows(h.open(s2), 'replacement-grant-admitted');
  await assertSettledOnce(ctx, s);
  // compatible cap 80000 admits; lowering to 20000 denies and preserves actual 24000
  await h.publishCap(s, { scope: 'account', cap: 80000 });
  const s3 = await h.newScenario({ share: s, replaceGrant: true });
  const r3 = await h.open(s3);
  eq(r3.kind, 'ok', 'cap-80000-denied');
  await h.close(s3, { reason: 'terminal' }).catch(() => {});
  await h.publishCap(s, { scope: 'account', cap: 20000 });
  const s4 = await h.newScenario({ share: s, replaceGrant: true });
  await refusedOrThrows(h.open(s4), 'cap-20000-admitted');
  const act = n((await ctx.q(`SELECT sum(actual_quantity)::text a FROM inference_operation_window WHERE operation_id=$1 AND metric='microusd' AND scope='account'`, [s.operationId]))[0].a);
  ok(act >= SETTLED, 'actual-not-preserved');
  // separate fresh platform cap 60000; second account denied after first consumes 24000
  const pa = await h.newScenario({ freshPlatform: true, platformCap: 60000 });
  await twoRoundsOpened(h, pa);
  await assertSettledOnce(ctx, pa);
  const pb = await h.newScenario({ platformFrom: pa, secondAccount: true });
  await refusedOrThrows(h.open(pb), 'second-account-admitted');
  // missing/empty snapshot, incompatible revision/retired id
  for (const variant of ['missing', 'empty', 'incompatible-revision', 'retired-id']) {
    const sv = await h.newScenario({ scopeVariant: variant });
    await refusedOrThrows(h.open(sv), `scope-${variant}`);
    eq(n((await ctx.q('SELECT count(*)::int c FROM inference_operation WHERE id=$1', [sv.operationId]))[0].c), 0, `scope-${variant}-row`);
  }
  // fixed/rolling cutoff and unresolved exposure across reset (DB clock polling)
  const fx = await h.newScenario({ window: { kind: 'fixed' } });
  await h.open(fx);
  await h.crossFixedBoundaryWithDbClock(fx);
  const held = await money(ctx, fx);
  ok(held.w.some((x) => n(x.u) > 0 || n(x.p) > 0), 'fixed-reset-released-unresolved');
  const rl = await h.newScenario({ window: { kind: 'rolling', durationSeconds: 1 } });
  await h.open(rl);
  const cut = await h.pollDbClockPast(rl, 1_000, 15_000);
  eq(cut, true, 'rolling-cutoff-not-crossed');
  const rolled = await money(ctx, rl);
  ok(rolled.w.some((x) => n(x.u) > 0 || n(x.p) > 0), 'rolling-unresolved-released');
  // rollback on one exhausted entry leaves every budget untouched
  const ex = await h.newScenario({ exhaustOneEntry: true });
  const snap = await ctx.q(`SELECT 'f' k, reserved_microusd::text r, settled_microusd::text s FROM storyteller_funding WHERE id=$1 UNION ALL SELECT 'r', reserved_microusd::text, settled_microusd::text FROM storyteller_run WHERE id=$2`, [ex.accountId, ex.runId]);
  await refusedOrThrows(h.open(ex), 'exhausted-entry-admitted');
  eq(await ctx.q(`SELECT 'f' k, reserved_microusd::text r, settled_microusd::text s FROM storyteller_funding WHERE id=$1 UNION ALL SELECT 'r', reserved_microusd::text, settled_microusd::text FROM storyteller_run WHERE id=$2`, [ex.accountId, ex.runId]), snap, 'rollback-money');
  eq(n((await ctx.q('SELECT count(*)::int c FROM inference_operation_window WHERE operation_id=$1', [ex.operationId]))[0].c), 0, 'rollback-windows');
}
async function twoRoundsOpened(h, s) {
  for (const ordinal of [1, 2]) {
    const a = await h.reserve(s, ordinal);
    await h.dispatch(s, a);
    await h.settle(s, a, { charge: CHARGE, input: 78000, output: 500 });
  }
  return h.close(s, { reason: 'terminal' });
}

async function reservationDispatch(ctx, h) {
  // two concurrent opens
  const s = await h.newScenario({});
  const [o1, o2] = await Promise.allSettled([h.open(s), h.open(s, { second: true })]);
  const states = [o1, o2].map((x) => (x.status === 'fulfilled' ? x.value.kind : 'rejected'));
  ok(states.filter((x) => x === 'ok').length >= 1, 'no-open-winner');
  eq(n((await ctx.q('SELECT count(*)::int c FROM inference_operation WHERE id=$1', [s.operationId]))[0].c), 1, 'duplicate-operation');
  eq(n((await money(ctx, s)).f.r), ENVELOPE, 'open-reserve-amount');
  // duplicate Activity and distinct Activity: no extra ordinal / headroom
  const a1 = await h.reserve(s, 1);
  const dup = await h.reserve(s, 1, { sameActivity: true });
  eq(dup.attemptId, a1.attemptId, 'duplicate-activity-new-attempt');
  await refusedOrThrows(h.reserve(s, 1, { distinctActivity: true }), 'distinct-activity-extra-ordinal');
  eq(n((await ctx.q('SELECT count(*)::int c FROM inference_attempt WHERE operation_id=$1', [s.operationId]))[0].c), 1, 'attempt-count');
  const head1 = await money(ctx, s);
  await refusedOrThrows(h.reserve(s, 2, { distinctActivity: true, wireMismatch: false }).then((r) => (r.terminal ? { kind: 'refused' } : { kind: 'ok' })), 'headroom-extra-activity');
  eq(await money(ctx, s), head1, 'headroom-changed');
  // exact mismatch
  await refusedOrThrows(h.reserve(s, 2, { wireMismatch: true }), 'mismatch-accepted');
  // lost reserve COMMIT ACK: durable row but no permit and no POST
  const sr = await h.newScenario({});
  await h.open(sr);
  const f0 = h.fetchCount();
  const reserveLost = await h.withLostCommit(sr, (o) => h.reserve(sr, 1, o));
  eq(reserveLost.fired, true, 'reserve-ack-not-lost');
  eq(h.fetchCount(), f0, 'fetch-after-lost-reserve');
  eq(n((await ctx.q(`SELECT count(*)::int c FROM inference_attempt WHERE operation_id=$1 AND state='reserved'`, [sr.operationId]))[0].c), 1, 'reserve-not-durable');
  // lost dispatch COMMIT ACK: durable dispatched observed, still no permit and no POST
  const dispLost = await h.withLostCommit(sr, async (o) => {
    const a2 = await h.reserve(sr, 1, { custody: o.custody });
    return h.dispatch(sr, a2, o);
  });
  eq(dispLost.fired, true, 'dispatch-ack-not-lost');
  eq((await ctx.q('SELECT state FROM inference_attempt WHERE operation_id=$1', [sr.operationId]))[0].state, 'dispatched', 'dispatch-not-durable');
  eq(h.fetchCount(), f0, 'fetch-after-lost-dispatch');
  // confirmed permit then exactly one POST
  const sp = await h.newScenario({});
  await h.open(sp);
  const ap = await h.reserve(sp, 1);
  const fp = h.fetchCount();
  const permit = await h.dispatch(sp, ap);
  eq(h.fetchCount(), fp, 'fetch-before-confirm');
  await h.post(sp, permit);
  eq(h.fetchCount(), fp + 1, 'post-count');
  await rejects(h.post(sp, permit), 'second-permit-use');
  eq(h.fetchCount(), fp + 1, 'second-post');
  // stop / grant / scope revocation races with expected prior version
  for (const kind of ['stop', 'grant-revoke', 'scope-revoke']) {
    const sx = await h.newScenario({});
    await h.open(sx);
    const ax = await h.reserve(sx, 1);
    await h.mutateAuthorityUnderLock(sx, kind);
    const before = h.fetchCount();
    await refusedOrThrows(h.dispatch(sx, ax), `${kind}-dispatched`);
    eq(h.fetchCount(), before, `${kind}-fetch`);
  }
  // close/dispatch both winner orders with exact versions
  for (const order of ['close-first', 'dispatch-first']) {
    const sc = await h.newScenario({});
    await h.open(sc);
    const ac = await h.reserve(sc, 1);
    const f = h.fetchCount();
    const race = await h.raceCloseDispatch(sc, ac, order);
    const op = (await ctx.q('SELECT state, revision FROM inference_operation WHERE id=$1', [sc.operationId]))[0];
    const at = (await ctx.q('SELECT state, revision FROM inference_attempt WHERE id=$1', [ac.attemptId]))[0];
    if (order === 'close-first') {
      eq([race.dispatchRefused, h.fetchCount() - f], [true, 0], 'close-first-send');
      eq(op.state === 'closed', true, 'close-first-state');
    } else {
      ok(at.state === 'dispatched' || at.state === 'uncertain', 'dispatch-first-state');
      eq(race.releasedUnsafe, false, 'unsafe-release');
    }
  }
  eq(n((await ctx.q('SELECT count(*)::int c FROM inference_attempt a JOIN inference_operation o ON o.id=a.operation_id WHERE o.state=\'closed\' AND a.state IN (\'dispatched\',\'uncertain\') AND o.pending_microusd=0')) [0].c), 0, 'closed-with-unresolved-attempt-released');
}

async function settlementClaims(ctx, h) {
  const claimsOf = async (ext) => n((await ctx.q(`SELECT count(*)::int c FROM inference_generation_claim WHERE external_generation_id=$1`, [Buffer.from(ext, 'utf8')]))[0].c);
  const one = async (opts = {}) => {
    const s = await h.newScenario(opts.scenario ?? {});
    await h.open(s);
    const a = await h.reserve(s, 1);
    await h.dispatch(s, a);
    return { s, a };
  };
  const { s, a } = await one();
  const r1 = await h.settle(s, a, { charge: CHARGE, input: 78000, output: 500, externalId: 'gen-dup-1' });
  eq(r1.kind, 'ok', 'settle-failed');
  eq(await claimsOf('gen-dup-1'), 1, 'claim-not-unique');
  // same owner exact duplicate is idempotent, no second debit
  const r1b = await h.settle(s, a, { charge: CHARGE, input: 78000, output: 500, externalId: 'gen-dup-1' });
  eq(r1b.kind, 'ok', 'exact-duplicate-refused');
  eq(n((await money(ctx, s)).f.s), CHARGE, 'duplicate-debit');
  // different local attempts, same supplier ID: second held, one claim, no new debit
  const two = await one();
  const conflict = await h.settle(two.s, two.a, { charge: CHARGE, input: 78000, output: 500, externalId: 'gen-dup-1' });
  ok(conflict.kind !== 'ok' || conflict.value?.held === true, 'collision-accepted');
  eq(await claimsOf('gen-dup-1'), 1, 'collision-second-claim');
  ok(n((await money(ctx, two.s)).f.s) === 0 || (await money(ctx, two.s)).w.every((x) => n(x.p) > 0 || n(x.u) > 0), 'collision-debited');
  // legacy claim collision (actual imported receipt) holds
  const legacy = await ctx.q(`SELECT convert_from(external_generation_id,'UTF8') ext FROM inference_generation_claim WHERE legacy_attempt_id IS NOT NULL LIMIT 1`);
  if (legacy.length) {
    const lg = await one();
    const lr = await h.settle(lg.s, lg.a, { charge: CHARGE, input: 78000, output: 500, externalId: legacy[0].ext });
    ok(lr.kind !== 'ok' || lr.value?.held === true, 'legacy-collision-accepted');
    eq(await claimsOf(legacy[0].ext), 1, 'legacy-claim-duplicated');
  }
  // rotation same issuer ok; distinct issuer fixture ok
  const rot = await one();
  eq((await h.settle(rot.s, rot.a, { charge: CHARGE, input: 78000, output: 500, externalId: 'gen-rot-2' })).kind, 'ok', 'rotation');
  const iss = await one();
  eq((await h.settle(iss.s, iss.a, { charge: CHARGE, input: 78000, output: 500, externalId: 'gen-dup-1', issuer: 'fixture:distinct' })).kind, 'ok', 'distinct-issuer');
  // incomplete then compatible metering
  const inc = await one();
  const partial = await h.settle(inc.s, inc.a, { partial: true });
  ok(partial.kind !== 'ok' || partial.value?.held === true, 'partial-accepted');
  const heldMoney = await money(ctx, inc.s);
  ok(heldMoney.w.every((x) => n(x.a) === 0 && (n(x.p) > 0 || n(x.u) > 0)), 'partial-released');
  eq((await h.settle(inc.s, inc.a, { charge: CHARGE, input: 78000, output: 500, externalId: 'gen-inc-3' })).kind, 'ok', 'compatible-after-incomplete');
  // wrong-attempt lookup
  const wa = await one();
  await refusedOrThrows(h.reconcile(wa.s, { attemptId: a.attemptId }), 'wrong-attempt-lookup');
  // lost settlement ACK: durable settlement, replay is idempotent
  const ls = await h.newScenario({});
  let la;
  const lost = await h.withLostCommit(ls, async (o) => {
    await h.open(ls, { custody: o.custody });
    la = await h.reserve(ls, 1, { custody: o.custody });
    await h.dispatch(ls, la);
    await h.post(ls, la);
    return h.settle(ls, la, { charge: CHARGE, input: 78000, output: 500, externalId: 'gen-lost-4', arm: o.arm });
  });
  eq(lost.fired, true, 'settle-ack-not-lost');
  eq((await ctx.q('SELECT state FROM inference_attempt WHERE id=$1', [la.attemptId]))[0].state, 'settled', 'settle-not-durable');
  eq(n((await money(ctx, ls)).f.s), CHARGE, 'settle-durable-debit');
  const replay = await h.settle(ls, la, { charge: CHARGE, input: 78000, output: 500, externalId: 'gen-lost-4' }).catch(() => ({ kind: 'refused' }));
  eq(n((await money(ctx, ls)).f.s), CHARGE, 'settle-replay-debit');
  void replay;
  // invalid content with known charge settles the charge only
  const inv = await one();
  await h.settle(inv.s, inv.a, { charge: CHARGE, input: 78000, output: 500, externalId: 'gen-inv-5', invalidContent: true });
  eq(n((await money(ctx, inv.s)).f.s), CHARGE, 'invalid-charge');
  // overrun: 21000 > 19815 preserved, held / stopped
  const ov = await one();
  await h.settle(ov.s, ov.a, { charge: 21000, input: 78000, output: 500, externalId: 'gen-over-6' });
  eq(n((await money(ctx, ov.s)).f.s), 21000, 'overrun-amount');
  eq((await ctx.q('SELECT (stopped OR EXISTS (SELECT 1 FROM inference_paid_lane WHERE stopped)) AS s FROM storyteller_funding WHERE id=$1', [ov.s.accountId]))[0].s, true, 'overrun-not-stopped');
  // partial/missing metering holds all windows/money
  const miss = await one();
  await h.settle(miss.s, miss.a, { missingMetering: true });
  const mm = await money(ctx, miss.s);
  ok(mm.w.every((x) => n(x.a) === 0 && n(x.rel) === 0), 'missing-released');
  // raw response / canary withheld
  const canary = h.canary;
  const dump = JSON.stringify(await ctx.q(`SELECT to_jsonb(a) r FROM inference_attempt a`));
  ok(typeof canary === 'string' && canary.length > 0 && !dump.includes(canary), 'canary-persisted');
}

async function legacyExclusion(ctx, h) {
  const cases = h.legacyMutators; // [{name, call}] for every mapped mutator from LEGACY 12
  ok(Array.isArray(cases) && cases.length > 0, 'mutator-map-missing');
  const before = await snapshotLegacyRows(ctx.q);
  const dbExecuted = [];
  const sourceFenceOnly = [];
  for (const m of cases) {
    if (m.kind === 'source-fence-only') {
      ok(typeof m.reason === 'string' && typeof m.testFile === 'string', `mutator-${m.id}-entry`);
      ok(await m.verifySource(), `mutator-${m.id}-source-fence`);
      sourceFenceOnly.push(m.id);
      continue;
    }
    const f = h.fetchCount();
    const r = await m.call();
    eq(r, { kind: 'refused', code: 'fence-refusal' }, `mutator-${m.id}`);
    eq(h.fetchCount(), f, `mutator-${m.id}-fetch`);
    dbExecuted.push(m.id);
  }
  ok(dbExecuted.length > 0, 'no-db-executed-mutator');
  eq(await snapshotLegacyRows(ctx.q), before, 'legacy-mutated');
  // Chamber aggregate cannot zero generic reserve
  const chamber = await h.chamberAggregateZeroReserve();
  eq(chamber.refused, true, 'chamber-not-refused');
  eq(chamber.reserveZeroed, false, 'chamber-zeroed-reserve');
  // actual old paid/uncertain attempt blocks cutover; unknown provenance never no-usage; no mode on partial evidence
  const blocked = await h.cutoverWithUnresolvedLegacy();
  eq([blocked.refused, blocked.lane.mode], [true, 'disabled'], 'unresolved-legacy-cutover');
  const unknown = await h.cutoverWithUnknownProvenance();
  eq([unknown.refused, unknown.treatedAsNoUsage], [true, false], 'unknown-provenance');
  const marker = await h.cutoverWithMarkerOnlyOrContradictory();
  eq([marker.refused, marker.lane.mode], [true, 'disabled'], 'marker-only-positive');
  // known source history counted once at dispatch
  const once = await h.knownHistoryQuotaCount();
  eq(once, 1, 'history-not-counted-once');
  return { dbExecuted, sourceFenceOnly };
}

async function sqlCrashDeadline(ctx, h) {
  const points = ['after-open', 'reserved-child', 'dispatch-before-post', 'dispatch-after-post', 'response-before-settle', 'settlement-before-close', 'lost-commit-close'];
  for (const point of points) {
    const s = await h.newScenario({});
    const f0 = h.fetchCount();
    const out = await h.runToPointAndReplace(s, point);
    // replacement/replay never resends
    ok(h.fetchCount() - f0 <= (['dispatch-after-post', 'response-before-settle', 'settlement-before-close', 'lost-commit-close'].includes(point) ? 1 : 0), `${point}-resend`);
    ok(out.replacementSends === 0, `${point}-replacement-send`);
    const op = (await ctx.q('SELECT state, pending_microusd::text p, unallocated_microusd::text u FROM inference_operation WHERE id=$1', [s.operationId]))[0];
    if (['dispatch-before-post', 'dispatch-after-post', 'response-before-settle'].includes(point)) {
      ok(n(op.p) > 0 || op.state !== 'closed', `${point}-released-unresolved`);
    }
  }
  // lost close COMMIT ACK: durable close, idempotent reread
  const sc = await h.newScenario({});
  await twoRoundsNoClose(h, sc);
  const lost = await h.withLostCommit(sc, (o) => h.close(sc, { ...o, reason: 'terminal' }));
  eq(lost.fired, true, 'close-ack-not-lost');
  eq((await ctx.q('SELECT state FROM inference_operation WHERE id=$1', [sc.operationId]))[0].state, 'closed', 'close-not-durable');
  await assertSettledOnce(ctx, sc);
  // deadline close: releases only proven-unused; unresolved retains liability across deadline/terminal
  const sd = await h.newScenario({ deadlineMs: 2000 });
  await h.open(sd);
  const unused = await h.reserve(sd, 1);
  await h.pollDbClockPast(sd, 2000, 15_000);
  const dc = await h.close(sd, { reason: 'deadline' });
  eq(dc.kind, 'ok', 'deadline-close');
  const sdw = await money(ctx, sd);
  ok(sdw.w.length > 0 && sdw.w.every((x) => n(x.p) === 0 && n(x.a) === 0), 'proven-unused-not-released');
  eq((await ctx.q('SELECT count(*)::int c FROM inference_attempt WHERE id=$1', [unused.attemptId]))[0].c, 1, 'unused-attempt-missing');
  const su = await h.newScenario({ deadlineMs: 2000 });
  await h.open(su);
  const ua = await h.reserve(su, 1);
  await h.dispatch(su, ua);
  await h.pollDbClockPast(su, 2000, 15_000);
  await h.close(su, { reason: 'deadline' });
  const hold = await money(ctx, su);
  ok(hold.w.some((x) => n(x.p) > 0 || n(x.u) > 0), 'unresolved-released-at-deadline');
  await h.close(su, { reason: 'terminal' });
  ok((await money(ctx, su)).w.some((x) => n(x.p) > 0 || n(x.u) > 0), 'unresolved-released-at-terminal');
  // cancellation during transport: known usage settles, unknown is not success
  const cn = await h.cancelDuringTransport({ known: true });
  eq(cn.settled, true, 'cancel-known-not-settled');
  const cu = await h.cancelDuringTransport({ known: false });
  eq(cu.success, false, 'cancel-unknown-success');
  ok(cu.unresolvedRetained === true, 'cancel-unknown-released');
  await h.stopAndDrain();
}
async function twoRoundsNoClose(h, s) {
  await h.open(s);
  for (const ordinal of [1, 2]) {
    const a = await h.reserve(s, ordinal);
    await h.dispatch(s, a);
    await h.settle(s, a, { charge: CHARGE, input: 78000, output: 500 });
  }
}

const wrap = (fn) => (deps) => async (ctx) => {
  if (typeof deps?.harness !== 'function') throw fail('adapter-missing');
  if (!ctx || typeof ctx.q !== 'function' || ctx.owned === undefined) throw fail('fixture-not-admitted');
  const h = await deps.harness(ctx);
  return fn(ctx, h, deps);
};

const GROUPS = [
  ['migrations-roles', migrationsRoles],
  ['historical-import', historicalImport],
  ['composite-budgets', compositeBudgets],
  ['reservation-dispatch', reservationDispatch],
  ['settlement-claims', settlementClaims],
  ['legacy-exclusion', legacyExclusion],
  ['sql-crash-deadline', sqlCrashDeadline],
];

export function createSqlCases(deps) {
  return Object.freeze(GROUPS.map(([id, fn]) => Object.freeze({ id, run: wrap(fn)(deps) })));
}

export { createFaultDatabase, twoRounds };
