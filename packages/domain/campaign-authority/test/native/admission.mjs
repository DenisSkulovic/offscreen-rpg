// D04-E1-18.T01 admission native scenarios A01-A08 (test-harness only; scenario execution NOT RUN, correctness against a
// real PostgreSQL UNVERIFIED). Loaded by run.mjs as the fixed `admission` group module. Importing performs no action or IO.
// The same file is the controlled-child entry (`node admission.mjs --d04-child`, forked only by the parent helper below).
// D04-E1-18.T02 appends A09-A14 (decision/authorization read schedules; same status: NOT RUN, real-PG correctness UNVERIFIED).
// Authority for the case text is PROOF.md section 2 rows A09-A14 (the commission summary labels differ for A10-A14; PROOF wins).
// Extra adapter/diagnostic reads used by A09-A14 (all read-only on the diagnostic connection): narrative_operation.campaign_id and a
// row digest md5(row::text) per owner/key (exact-receipt replay proof). The stored offer (scene/offer/choice ids) is NOT mapped by
// any adapter and is refused with typed `scope-underived` (never guessed). Replays/refusals are observed at the decision tx owner-lock
// (pause-after) because a zero-write path hits no other mapped point; a read other than readCurrent hits no mapped point at all.
// No environment lookup, no production hook, no reset/cleanup, no sleep-ordered races (barriers only; the single bounded
// poll below only OBSERVES a lock wait on the diagnostic connection).
import { readFileSync, realpathSync } from 'node:fs';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { FAULT_MODES, POINT_TABLE, SCOPE_KEYS, TX_ROLES, UNMAPPED_POINTS } from './faults.mjs';
import { runControlledAction, spawnControlledChild } from './child.mjs';

export class AdmissionRefusal extends Error {
  constructor(code, detail) {
    super(detail ? `admission scenario refused: ${code} (${detail})` : `admission scenario refused: ${code}`);
    this.name = 'AdmissionRefusal';
    this.code = code;
  }
}
const refuse = (code, detail) => { throw new AdmissionRefusal(code, detail); };
const expectEqual = (label, actual, expected) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) refuse('assertion', `${label}: expected ${JSON.stringify(expected)} got ${JSON.stringify(actual)}`);
};
const expectTrue = (label, value) => { if (value !== true) refuse('assertion', label); };

const CHILD_FLAG = '--d04-child';
const MODULE_PATH = fileURLToPath(import.meta.url);
const MIGRATIONS = fileURLToPath(new URL('../../../../foundation/db/migrations/', import.meta.url));
const OUTBOX_RELATION = 'public.outbox'; // ASSUMPTION: verified to exist via to_regclass before use; absent => typed refusal.
const NOTICE_TOPIC = 'narrative.operation.v1';

/* --------------------------------------------------------------------------------------------- point guards */
export function requirePoints(ids) {
  for (const id of ids) {
    if (!Object.hasOwn(POINT_TABLE, id)) refuse('absent-point', id);
    if (UNMAPPED_POINTS.some((u) => u.id === id)) refuse('unmapped-point', id);
  }
  return Object.freeze([...ids]);
}
const roleOk = (point, role) => { if (!TX_ROLES.includes(role) || !POINT_TABLE[point].roles.includes(role)) refuse('bad-role', `${point}/${role}`); };
// Physical occurrences per point derived from the source signature table (WV variants list one signature per physical write).
const occurrencesOf = (point) => (POINT_TABLE[point].sigs ? POINT_TABLE[point].sigs.length : 1);

/* ----------------------------------------------------------------------------------------- context preconditions */
function requireCtx(ctx) {
  if (!ctx || ctx.group !== 'admission') refuse('bad-context', 'group');
  if (!ctx.diagnostic || typeof ctx.diagnostic.query !== 'function') refuse('missing-diagnostic');
  if (!ctx.lease || typeof ctx.lease !== 'object') refuse('missing-lease');
  if (!ctx.manifest || typeof ctx.manifest.nonce !== 'string') refuse('missing-manifest');
  if (!ctx.setupReceipt || ctx.setupReceipt.complete !== true) refuse('missing-setup-receipt');
  if (typeof ctx.reserveConnections !== 'function' || typeof ctx.releaseConnections !== 'function') refuse('missing-connection-budget');
  return ctx;
}
async function q(ctx, sql, params = []) { // diagnostic connection, read-only statements only
  if (!/^\s*(select|with)\b/i.test(sql)) refuse('diagnostic-not-read-only', sql.slice(0, 24));
  return (await ctx.diagnostic.query(sql, params)).rows;
}
const one = async (ctx, sql, params) => { const r = await q(ctx, sql, params); expectEqual('single row', r.length, 1); return r[0]; };

/* ------------------------------------------------------------------------------------------------- seeding */
// Seed uses the diagnostic client (separate, unpatched path); one manifest/budget/owner pair per schedule.
async function seedSchedule(ctx, openings = 2, extra = {}) {
  const { drizzle } = await import('drizzle-orm/node-postgres');
  const { seedFixture } = await import('../../dist-test/fixture/seed.js');
  await loadInputs();
  const keysA = Array.from({ length: openings }, () => [randomUUID(), 'opening']);
  const keysB = [[keysA[0][0], 'opening']]; // owner B same key: independent
  const decisionKeys = Array.from({ length: extra.decisionsA ?? 0 }, () => randomUUID());
  const decisionKeysB = Array.from({ length: extra.decisionsB ?? 0 }, () => randomUUID());
  for (const k of decisionKeys) keysA.push([k, 'decision']);
  for (const k of decisionKeysB) keysB.push([k, 'decision']);
  if (extra.crossKind) keysA.push([keysA[0][0], 'decision']); // same key under both kinds, for the cross-kind conflict case
  const db = drizzle(ctx.diagnostic);
  const seed = await db.transaction((tx) => seedFixture(tx, { allowlist: { A: keysA, B: keysB } }));
  return Object.freeze({ seed, keys: keysA.filter((k) => k[1] === 'opening').map((k) => k[0]), decisionKeys, decisionKeysB, ownerA: seed.owners.A.ownerId, ownerB: seed.owners.B.ownerId });
}

/* --------------------------------------------------------------------------------------------- primary reads */
export async function snapshot(ctx, s, ownerId = s.ownerA, clientKey = null) {
  const key = clientKey === null ? '%' : clientKey;
  const out = {};
  out.ops = (await one(ctx, 'SELECT count(*)::int n FROM narrative_operation WHERE owner_id=$1 AND client_key::text LIKE $2', [ownerId, key])).n;
  out.associated = (await one(ctx, 'SELECT count(*)::int n FROM narrative_operation WHERE owner_id=$1 AND client_key::text LIKE $2 AND campaign_id IS NOT NULL', [ownerId, key])).n;
  out.campaigns = (await one(ctx, 'SELECT count(*)::int n FROM narrative_campaign WHERE owner_id=$1', [ownerId])).n;
  out.stages = (await one(ctx, 'SELECT count(*)::int n FROM campaign_authority_fixture.fx_custody WHERE owner_id=$1', [ownerId])).n;
  out.preps = (await one(ctx, 'SELECT count(*)::int n FROM campaign_authority_fixture.fx_opening WHERE owner_id=$1', [ownerId])).n;
  out.prepDigest = (await one(ctx, "SELECT coalesce(md5(string_agg(prep_canonical, '|' ORDER BY operation_id)), '') d FROM campaign_authority_fixture.fx_opening WHERE owner_id=$1", [ownerId])).d;
  const b = await one(ctx, 'SELECT openings, operations, charged_bytes FROM campaign_authority_fixture.fx_budget WHERE manifest_id=$1', [s.seed.manifestId]);
  out.budget = { openings: b.openings, operations: b.operations, bytes: b.charged_bytes };
  if ((await one(ctx, 'SELECT to_regclass($1) IS NOT NULL ok', [OUTBOX_RELATION])).ok !== true) refuse('absent-mapping', 'outbox relation');
  out.notices = (await one(ctx, `SELECT count(*)::int n FROM ${OUTBOX_RELATION} WHERE topic=$1 AND payload::text LIKE '%' || $2 || '%'`, [NOTICE_TOPIC, ownerId])).n;
  return out;
}
const operationIdOf = async (ctx, ownerId, clientKey) => (await one(ctx, 'SELECT id::text FROM narrative_operation WHERE owner_id=$1 AND client_key=$2::uuid', [ownerId, clientKey])).id;

/* --------------------------------------------------------------------------------------------------- inputs */
// Shared scenario inputs come from the compiled fixture module dist-test/fixture/inputs.js (inputs.ts). It is loaded once, asynchronously,
// by seedSchedule (before any session opens); buildInputs itself is synchronous and FAILS CLOSED when the build output is missing.
// Origins are process-local identities and are never serialized: the parent sends data only; the child builds origins in its own registry.
let INPUTS = null;
async function loadInputs() {
  if (INPUTS !== null) return INPUTS;
  try { INPUTS = await import('../../dist-test/fixture/inputs.js'); } catch (e) { refuse('absent-mapping', `dist-test/fixture/inputs.js not built (${e && e.code ? e.code : 'import-failed'})`); }
  return INPUTS;
}
const underived = (what) => refuse('scope-underived', `${what}: database-reserved id, not derivable from the seed (never substituted)`);
function buildInputs(kind, s, scope = {}) {
  if (INPUTS === null) refuse('absent-mapping', `inputs for ${kind}: fixture inputs module not loaded`);
  if (!s || !s.seed) refuse('absent-mapping', `inputs for ${kind}: seed`);
  const owner = scope.ownerId ?? s.ownerA; // builders refuse a foreign owner/key/operation with a typed CampaignAuthorityFailure
  if (kind === 'submit-opening') {
    if (typeof scope.clientKey !== 'string') refuse('absent-mapping', 'submit-opening clientKey');
    return { command: INPUTS.openingCommand(s.seed, owner, scope.clientKey) };
  }
  if (kind === 'drive-opening') {
    if (typeof scope.operationId !== 'string') refuse('absent-mapping', 'drive-opening operationId');
    return { ref: INPUTS.operationRef(s.seed, owner, scope.operationId), hostId: randomUUID() };
  }
  if (kind === 'decide') {
    if (typeof scope.clientKey !== 'string' || !scope.offer || typeof scope.choiceId !== 'string') refuse('absent-mapping', 'decide clientKey/offer/choiceId');
    return { command: INPUTS.decisionCommand(s.seed, owner, scope.clientKey, scope.offer, scope.choiceId), actorLabel: owner === s.ownerB ? 'B' : 'A' };
  }
  if (kind === 'read-current') return underived('read-current request shape (no request builder in the fixture inputs module)');
  // start/bind/mark need the stored campaign/mission ids, the live Binding and the Start/Bind/classified tuples (all database state).
  return underived(`${kind} scope/binding`);
}

/* ------------------------------------------------------------------------------------------ child protocol */
function deadlineOf(ms) { return { monotonicEndMs: performance.now() + ms, wallEndEpochMs: Date.now() + ms }; }

class Session {
  constructor(ctx, spec, payload) {
    this.ctx = ctx; this.spec = spec; this.hits = []; this.waiters = []; this.finished = null; this.armed = false; this.released = new Set();
    ctx.reserveConnections(1); this.conns = 1;
    this.link = ctx.track(spawnControlledChild({
      fork, modulePath: MODULE_PATH, args: [CHILD_FLAG], boundMs: ctx.limits.scheduleMs,
      onFrame: (f) => this.#frame(f),
    }));
    this.exit = this.link.waitExit();
    this.link.child.send({ type: 'd04-init', payload });
    this.link.send({ type: 'arm', actionId: spec.actionId, spec });
  }
  #frame(f) {
    if (f.type === 'armed') this.armed = true;
    if (f.type === 'hit') { this.hits.push(f); const w = this.waiters.shift(); if (w) w(f); }
    if (f.type === 'finished') this.finished = f;
  }
  nextHit(stage) {
    const hit = this.hits.find((h) => h.stage === stage && !h.taken);
    const take = (h) => {
      if (h.stage !== stage) refuse('wrong-hit', `${h.stage} expected ${stage}`);
      h.taken = true; expectEqual('hit point', [h.point, h.occurrence, h.txRole], [this.spec.point, this.spec.occurrence, this.spec.txRole]);
      return h;
    };
    if (hit) return Promise.resolve(take(hit));
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new AdmissionRefusal('missing-hit', `${this.spec.point}:${stage}`)), this.ctx.limits.scheduleMs);
      this.waiters.push((h) => { clearTimeout(t); try { resolve(take(h)); } catch (e) { reject(e); } });
    });
  }
  release(hit) {
    if (this.released.has(hit.barrierId)) refuse('duplicate-release', hit.barrierId);
    this.released.add(hit.barrierId);
    this.link.send({ type: 'release', actionId: this.spec.actionId, barrierId: hit.barrierId });
  }
  async done(expect) { // exit record + closed finish frame: exact hit/forward/commit/rollback/discard counts
    const exit = await this.exit;
    this.ctx.releaseConnections(this.conns); this.conns = 0;
    if (exit.violation) throw exit.violation;
    expectEqual('child exit', [exit.code, exit.reaped], [0, true]);
    const f = this.finished;
    if (!f) refuse('missing-finished', this.spec.actionId);
    expectEqual('finish error', f.errorCategory, null);
    expectEqual('matched', f.matched, 1);
    expectEqual('point', f.points, [{ point: this.spec.point, occurrence: this.spec.occurrence }]);
    expectEqual('hit count', this.hits.length, this.spec.mode === 'pause-before-and-after' ? 2 : this.spec.mode.startsWith('pause') ? 1 : 0);
    expectEqual('all hits released', this.hits.every((h) => this.released.has(h.barrierId)), true);
    expectEqual('forwarded', f.forwarded, this.spec.mode === 'commit-before-forward' ? 0 : 1);
    if (this.spec.mode === 'rollback-after') expectEqual('rollback/commit', [f.rollbacks >= 1, f.commits], [true, 0]);
    if (this.spec.mode === 'commit-before-forward') expectEqual('commit-before', [f.commits, f.releases.filter(Boolean).length], [0, 1]);
    if (this.spec.mode === 'commit-after-forward') expectEqual('commit-after', [f.commits, f.releases.filter(Boolean).length], [1, 1]);
    if (expect) expectEqual('extra expectations', expect(f), true);
    return f;
  }
}

function makeSpec(ctx, s, o) {
  if (!FAULT_MODES.includes(o.mode)) refuse('bad-mode', o.mode);
  roleOk(o.point, o.txRole);
  if (!POINT_TABLE[o.point].modes.includes(o.mode)) refuse('bad-mode', `${o.mode}@${o.point}`);
  const scope = { nonce: ctx.manifest.nonce, ...o.scope };
  for (const k of Object.keys(scope)) if (!SCOPE_KEYS.includes(k)) refuse('bad-scope', k);
  const tag = `${o.scenarioId}-${o.point}-${o.occurrence}-${o.mode}-${o.child ?? 'c1'}`;
  return Object.freeze({
    actionId: `${tag}-${randomUUID().slice(0, 8)}`, scenarioId: o.scenarioId, childId: `${tag}`.slice(0, 80),
    action: o.action, txRole: o.txRole, point: o.point, occurrence: o.occurrence, mode: o.mode, scope,
  });
}
function openSession(ctx, s, o) {
  const spec = makeSpec(ctx, s, o);
  const p = ctx.diagnostic.connectionParameters; // pg.Client public field; ASSUMPTION (see receipt)
  if (!p || typeof p.host !== 'string') refuse('absent-mapping', 'diagnostic connectionParameters');
  const config = { host: p.host, port: p.port, user: p.user, password: p.password, database: p.database, application_name: 'd04-admission-child' };
  return new Session(ctx, spec, { config, seed: s.seed, spec, inputs: o.inputs ?? buildInputs(o.action, s, o.scope), registration: { host: 'native-admission', purpose: o.txRole, subject: o.action, generation: 1, childId: spec.childId } });
}

// One faulted action, optionally with a diagnostic hook run while a barrier is held.
async function faultRun(ctx, s, o, hold) {
  const session = openSession(ctx, s, o);
  try {
    const stages = o.mode === 'pause-before-and-after' ? ['before', 'after'] : o.mode === 'pause-before' ? ['before'] : o.mode === 'pause-after' ? ['after'] : [];
    for (const stage of stages) {
      const hit = await session.nextHit(stage);
      if (hold) await hold(stage, hit, session);
      session.release(hit);
    }
    return await session.done(o.expect);
  } catch (e) { try { session.link.kill(); } catch { /* owned child only */ } throw e; }
}

// Lock race: winner paused before+after owner-lock, loser paused before; diagnostic proves the ungranted Lock wait.
async function lockRace(ctx, s, o) {
  const winner = openSession(ctx, s, { ...o.winner, point: 'owner-lock', mode: 'pause-before-and-after', occurrence: 1, child: 'win', scenarioId: o.scenarioId, scope: { ownerId: o.ownerId, ...o.winner.scope } });
  const loser = openSession(ctx, s, { ...o.loser, point: 'owner-lock', mode: 'pause-before', occurrence: 1, child: 'lose', scenarioId: o.scenarioId, scope: { ownerId: o.ownerId, ...o.loser.scope } });
  try {
    const wBefore = await winner.nextHit('before');
    const lBefore = await loser.nextHit('before'); // loser parked BEFORE its lock query: both clients arrived before the common lock
    winner.release(wBefore);
    const wAfter = await winner.nextHit('after'); // winner holds the owner lock
    loser.release(lBefore);
    let blocked = null;
    for (let i = 0; i < 200 && blocked === null; i += 1) { // bounded observation poll, not ordering
      const r = await q(ctx, "SELECT pid, wait_event_type, wait_event, granted FROM pg_stat_activity a LEFT JOIN pg_locks l ON l.pid=a.pid AND l.granted=false WHERE a.pid=$1 AND a.wait_event_type='Lock' LIMIT 1", [lBefore.backendPid]);
      if (r.length === 1) blocked = r[0]; else await new Promise((res) => setTimeout(res, 25));
    }
    if (blocked === null) refuse('missing-lock-wait', 'loser never observed in wait_event_type Lock');
    expectEqual('waiter ungranted Lock', [blocked.wait_event_type, blocked.granted === false || blocked.granted === null], ['Lock', true]);
    const blockers = (await one(ctx, 'SELECT pg_blocking_pids($1) AS b', [lBefore.backendPid])).b;
    expectTrue('winner pid among pg_blocking_pids', blockers.includes(wAfter.backendPid));
    if (o.whileHeld) await o.whileHeld();
    winner.release(wAfter);
    const wf = await winner.done(o.expectWinner);
    const lf = await loser.done(o.expectLoser);
    return { winner: wf, loser: lf };
  } catch (e) { for (const x of [winner, loser]) { try { x.link.kill(); } catch { /* owned */ } } throw e; }
}

// Baseline reserve through the closed protocol: observe-only final-clock hit (proves final-clock) on the reserve transaction.
const reserveBaseline = (ctx, s, scenarioId, ownerId, clientKey) => faultRun(ctx, s, {
  scenarioId, action: 'submit-opening', txRole: 'reserve', point: 'final-clock', occurrence: 1, mode: 'pause-after', child: `base-${clientKey.slice(0, 6)}`,
  scope: { manifestId: s.seed.manifestId, ownerId, clientKey },
});

/* ------------------------------------------------------------------------------------------------ scenarios */
const SCENARIO_POINTS = Object.freeze({
  A01: [],
  A02: ['owner-lock', 'reserve-budget', 'reserve-operation'],
  A03: ['reserve-budget', 'reserve-operation', 'final-clock'],
  A04: ['commit', 'reserve-budget', 'reserve-operation'],
  A05: ['owner-lock', 'prep-genesis-revision', 'prep-opening', 'commit', 'final-clock'],
  A06: ['admit-campaign', 'admit-root', 'admit-association', 'admit-stage', 'admit-active', 'admit-notice'],
  A07: ['commit', 'admit-campaign', 'admit-notice', 'initial-selector-commit', 'final-clock'],
  A08: ['owner-lock', 'start', 'bind', 'mark-event', 'mark-custody', 'mark-operation', 'mark-view'],
  A09: ['owner-lock', 'decision-budget', 'decision-operation', 'decision-stage', 'decision-active', 'decision-notice'],
  A10: ['owner-lock'],
  A11: ['owner-lock'],
  A12: ['owner-lock', 'mark-operation'],
  A13: ['owner-lock', 'initial-selector-commit'],
  A14: ['initial-selector-commit'],
});
for (const ids of Object.values(SCENARIO_POINTS)) requirePoints(ids);

async function a01(ctx) {
  requireCtx(ctx);
  expectEqual('A01-upgrade receipt', [ctx.setupReceipt.kind, ctx.setupReceipt.complete], ['A01-upgrade', true]);
  const tag = ctx.setupReceipt.d04Tag;
  if (typeof tag !== 'string' || !/^\d{4,}_campaign_authority_e1$/.test(tag)) refuse('bad-receipt', 'd04Tag');
  const sql = readFileSync(`${MIGRATIONS}${tag}.sql`, 'utf8'); // exact reviewed migration bytes
  const tables = [...sql.matchAll(/CREATE TABLE "([a-z_]+)" \(([\s\S]*?)\n\);/g)].map((m) => ({ name: m[1], body: m[2] }));
  expectEqual('permanent tables', tables.map((t) => t.name).sort(), ['narrative_campaign', 'narrative_operation', 'narrative_scene']);
  for (const t of tables) {
    const cols = [...t.body.matchAll(/^\t"([a-z_]+)" /gm)].map((m) => m[1]);
    const actual = (await q(ctx, "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [t.name])).map((r) => r.column_name);
    expectEqual(`${t.name} columns`, actual, cols);
    const declared = [...[...t.body.matchAll(/CONSTRAINT "([a-z_0-9]+)"/g)].map((m) => m[1]), ...[...sql.matchAll(new RegExp(`ALTER TABLE "${t.name}" ADD CONSTRAINT "([a-z_0-9]+)"`, 'g'))].map((m) => m[1])].sort();
    const live = (await q(ctx, "SELECT conname FROM pg_constraint WHERE conrelid=('public.'||quote_ident($1))::regclass AND contype IN ('c','u','p','f') ORDER BY 1", [t.name])).map((r) => r.conname);
    const pk = (await q(ctx, "SELECT conname FROM pg_constraint WHERE conrelid=('public.'||quote_ident($1))::regclass AND contype='p'", [t.name])).map((r) => r.conname);
    expectEqual(`${t.name} named constraints`, live.filter((n) => !pk.includes(n)), declared.filter((n) => !pk.includes(n)));
    expectEqual(`${t.name} primary key present`, pk.length, 1);
  }
  const fk = (await one(ctx, "SELECT count(*)::int n FROM pg_constraint WHERE contype='f' AND conrelid IN ('public.narrative_campaign'::regclass,'public.narrative_operation'::regclass,'public.narrative_scene'::regclass)")).n;
  expectEqual('foreign key count', fk, [...sql.matchAll(/ADD CONSTRAINT "[a-z_0-9]+" FOREIGN KEY/g)].length);
  expectEqual('fixture schema only after setup receipt', (await one(ctx, "SELECT count(*)::int n FROM pg_namespace WHERE nspname='campaign_authority_fixture'")).n, 1);
  return { kind: ctx.setupReceipt.kind, tables: tables.length, foreignKeys: fk };
}

async function a02(ctx) {
  requireCtx(ctx);
  const results = [];
  for (const order of ['first-wins', 'second-wins']) { // both winner orders on distinct seeds (distinct owner/key/budget)
    const s = await seedSchedule(ctx, 1);
    const key = s.keys[0];
    const wid = order === 'first-wins' ? 'client-1' : 'client-2';
    const lid = order === 'first-wins' ? 'client-2' : 'client-1';
    const base = { scenarioId: `A02-${order}`, txRole: 'reserve', action: 'submit-opening', scope: { manifestId: s.seed.manifestId, clientKey: key } };
    const before = await snapshot(ctx, s, s.ownerA, key);
    const r = await lockRace(ctx, s, {
      scenarioId: base.scenarioId, ownerId: s.ownerA,
      winner: { ...base, child: wid, inputs: undefined }, loser: { ...base, child: lid, inputs: undefined },
    });
    const after = await snapshot(ctx, s, s.ownerA, key);
    expectEqual('one op, one charge, no campaign/stage/notice', [after.ops - before.ops, after.budget.operations - before.budget.operations, after.budget.openings - before.budget.openings, after.campaigns, after.stages, after.notices], [1, 1, 1, 0, 0, 0]);
    results.push({ order, winner: r.winner.points.length });
  }
  return { orders: results.length };
}

async function a03(ctx) {
  requireCtx(ctx);
  const s = await seedSchedule(ctx, 1);
  const before = await snapshot(ctx, s, s.ownerA, s.keys[0]);
  await reserveBaseline(ctx, s, 'A03', s.ownerA, s.keys[0]);
  const after = await snapshot(ctx, s, s.ownerA, s.keys[0]);
  expectEqual('reserve effect counts', [after.ops - before.ops, after.budget.operations - before.budget.operations, after.budget.openings - before.budget.openings], [1, 1, 1]);
  expectEqual('zero admit-* and notice', [after.campaigns, after.associated, after.stages, after.notices], [0, 0, 0, 0]);
  const other = await snapshot(ctx, s, s.ownerB);
  expectEqual('cross-owner untouched', [other.ops, other.campaigns], [0, 0]);
  return { reserved: 1 };
}

async function a04(ctx) {
  requireCtx(ctx);
  const out = [];
  for (const mode of ['commit-before-forward', 'commit-after-forward']) {
    const s = await seedSchedule(ctx, 1);
    const key = s.keys[0];
    const before = await snapshot(ctx, s, s.ownerA, key);
    const f = await faultRun(ctx, s, { scenarioId: `A04-${mode}`, action: 'submit-opening', txRole: 'reserve', point: 'commit', occurrence: 1, mode, scope: { manifestId: s.seed.manifestId, ownerId: s.ownerA, clientKey: key } });
    const after = await snapshot(ctx, s, s.ownerA, key); // fresh exact primary read on the diagnostic connection
    const committed = mode === 'commit-after-forward' ? 1 : 0;
    expectEqual(`${mode} ops/budget`, [after.ops - before.ops, after.budget.operations - before.budget.operations, after.budget.openings - before.budget.openings], [committed, committed, committed]);
    expectEqual('no admit/notice/wake', [after.campaigns, after.stages, after.notices], [0, 0, 0]);
    out.push({ mode, commits: f.commits });
  }
  return { variants: out.length };
}

// Seed + committed reserve (no fault beyond observed final-clock); returns ids needed by later schedules.
async function reserved(ctx, scenarioId, openings = 1) {
  const s = await seedSchedule(ctx, openings);
  const key = s.keys[0];
  await reserveBaseline(ctx, s, scenarioId, s.ownerA, key);
  return { s, key, operationId: await operationIdOf(ctx, s.ownerA, key) };
}

async function a05(ctx) {
  requireCtx(ctx);
  const checked = [];
  const table = [['prep-genesis-revision', occurrencesOf('prep-genesis-revision')], ['prep-opening', occurrencesOf('prep-opening')]];
  for (const [point, n] of table) {
    for (let occurrence = 1; occurrence <= n; occurrence += 1) {
      const { s, key, operationId } = await reserved(ctx, `A05-${point}-${occurrence}`);
      const before = await snapshot(ctx, s, s.ownerA, key);
      const scope = { ownerId: s.ownerA, operationId, clientKey: key };
      if (point === 'prep-genesis-revision') underived('A05 setup libraryId (the mount grant carries no libraryId; setup libraryId is a reserved random id)');
      await faultRun(ctx, s, { scenarioId: `A05-${point}-${occurrence}`, action: 'drive-opening', txRole: 'original-prep', point, occurrence, mode: 'rollback-after', scope });
      const after = await snapshot(ctx, s, s.ownerA, key);
      expectEqual('rollback: original reserve retained, no prep/campaign', [after.ops, after.preps, after.campaigns, after.budget], [before.ops, before.preps, before.campaigns, before.budget]);
      checked.push(`${point}#${occurrence}`);
    }
  }
  for (const mode of ['commit-before-forward', 'commit-after-forward']) { // COMMIT ambiguity in original-prep
    const { s, key, operationId } = await reserved(ctx, `A05-${mode}`);
    const before = await snapshot(ctx, s, s.ownerA, key);
    await faultRun(ctx, s, { scenarioId: `A05-${mode}`, action: 'drive-opening', txRole: 'original-prep', point: 'commit', occurrence: 1, mode, scope: { ownerId: s.ownerA, operationId, clientKey: key } });
    const after = await snapshot(ctx, s, s.ownerA, key);
    expectEqual('prep rows by branch (no duplicate genesis)', after.preps - before.preps, mode === 'commit-after-forward' ? 1 : 0);
    expectEqual('no campaign yet', after.campaigns, 0);
    checked.push(mode);
  }
  return { checked: checked.length };
}

async function a06(ctx) {
  requireCtx(ctx);
  const checked = [];
  for (const point of ['admit-campaign', 'admit-root', 'admit-association', 'admit-stage', 'admit-active', 'admit-notice']) {
    for (let occurrence = 1; occurrence <= occurrencesOf(point); occurrence += 1) {
      const { s, key, operationId } = await reserved(ctx, `A06-${point}-${occurrence}`);
      await faultRun(ctx, s, { scenarioId: `A06-${point}-prep`, action: 'drive-opening', txRole: 'original-prep', point: 'final-clock', occurrence: 1, mode: 'pause-after', scope: { manifestId: s.seed.manifestId, ownerId: s.ownerA, operationId } }); // preparation committed first
      const before = await snapshot(ctx, s, s.ownerA, key);
      if (point === 'admit-root') underived('A06 libraryId/rootId'); // reserved random ids in the stored setup; operationId is NOT the root id
      if (point === 'admit-active') underived('A06 campaignId'); // reservedCampaignId is a stored random id; operationId is NOT the campaign id
      const scope = { ownerId: s.ownerA, operationId, openingOperationId: operationId };
      await faultRun(ctx, s, { scenarioId: `A06-${point}-${occurrence}`, action: 'drive-opening', txRole: 'opening-admit', point, occurrence, mode: 'rollback-after', scope });
      const after = await snapshot(ctx, s, s.ownerA, key);
      expectEqual('zero partial admission, prep retained byte-exact', [after.campaigns, after.associated, after.stages, after.notices, after.preps, after.prepDigest], [0, 0, 0, 0, before.preps, before.prepDigest]);
      checked.push(`${point}#${occurrence}`);
    }
  }
  return { checked: checked.length };
}

async function a07(ctx) {
  requireCtx(ctx);
  const out = [];
  for (const mode of ['commit-before-forward', 'commit-after-forward']) {
    const { s, key, operationId } = await reserved(ctx, `A07-${mode}`);
    await faultRun(ctx, s, { scenarioId: `A07-${mode}-prep`, action: 'drive-opening', txRole: 'original-prep', point: 'final-clock', occurrence: 1, mode: 'pause-after', scope: { manifestId: s.seed.manifestId, ownerId: s.ownerA, operationId } });
    const before = await snapshot(ctx, s, s.ownerA, key);
    await faultRun(ctx, s, { scenarioId: `A07-${mode}`, action: 'drive-opening', txRole: 'opening-admit', point: 'commit', occurrence: 1, mode, scope: { ownerId: s.ownerA, operationId, clientKey: key } });
    const after = await snapshot(ctx, s, s.ownerA, key); // primary observation on fresh connection; the write is never repeated
    const c = mode === 'commit-after-forward' ? 1 : 0;
    expectEqual(`${mode} exact campaign/stage/notice`, [after.campaigns - before.campaigns, after.stages - before.stages, after.notices - before.notices, after.associated - before.associated], [c, c, c, c]);
    out.push(mode);
  }
  return { variants: out.length };
}

async function a08(ctx) {
  requireCtx(ctx);
  const racing = [['start', 'start', 'mark'], ['bind', 'bind', 'mark']];
  const orders = [];
  for (const [label, first, second] of racing) {
    for (const flip of [false, true]) { // both lock orders
      const { s, key, operationId } = await reserved(ctx, `A08-${label}-${flip}`);
      const [w, l] = flip ? [second, first] : [first, second];
      const spec = (role) => ({ txRole: role, action: role === 'mark' ? 'mark' : role, scope: { operationId, clientKey: key } });
      const before = await snapshot(ctx, s, s.ownerA, key);
      await lockRace(ctx, s, { scenarioId: `A08-${label}-${flip ? 'mark-first' : `${label}-first`}`, ownerId: s.ownerA, winner: spec(w), loser: spec(l) });
      const after = await snapshot(ctx, s, s.ownerA, key);
      expectEqual('no other writes (no new ops/campaigns/charges)', [after.ops, after.campaigns, after.budget], [before.ops, before.campaigns, before.budget]);
      orders.push(`${label}:${w}>${l}`);
    }
  }
  return { orders: orders.length };
}

/* ------------------------------------------------------------------------------- T02 decision/read schedules */
const opDigest = async (ctx, ownerId, key) => (await one(ctx, "SELECT coalesce(md5(row_to_json(o)::text),'') d FROM narrative_operation o WHERE owner_id=$1 AND client_key=$2::uuid", [ownerId, key])).d;
const campaignOf = async (ctx, ownerId, key) => {
  const c = (await one(ctx, 'SELECT campaign_id::text c FROM narrative_operation WHERE owner_id=$1 AND client_key=$2::uuid', [ownerId, key])).c;
  if (typeof c !== 'string') refuse('absent-mapping', 'opening not associated (no campaign_id)');
  return c;
};
// The stored current offer (scene/offer/choice ids, sequence) is not exposed by any adapter read: refused, never guessed.
const storedOffer = async () => underived('stored current offer (sceneId/offerId/choiceIds/sequence)');
// Seed, reserve, prepare and admit one opening (no fault beyond observed final-clock hits), then resolve campaign and offer.
async function admittedCampaign(ctx, scenarioId, extra, keyIndex = 0) {
  const s = await seedSchedule(ctx, 2, extra);
  const key = s.keys[keyIndex];
  await reserveBaseline(ctx, s, `${scenarioId}-r${keyIndex}`, s.ownerA, key);
  const operationId = await operationIdOf(ctx, s.ownerA, key);
  await faultRun(ctx, s, { scenarioId: `${scenarioId}-prep`, action: 'drive-opening', txRole: 'original-prep', point: 'final-clock', occurrence: 1, mode: 'pause-after', scope: { manifestId: s.seed.manifestId, ownerId: s.ownerA, operationId } });
  await faultRun(ctx, s, { scenarioId: `${scenarioId}-admit`, action: 'drive-opening', txRole: 'opening-admit', point: 'final-clock', occurrence: 1, mode: 'pause-after', scope: { manifestId: s.seed.manifestId, ownerId: s.ownerA, operationId } });
  const campaignId = await campaignOf(ctx, s.ownerA, key);
  return { s, key, operationId, campaignId, offer: await storedOffer(ctx, s, campaignId) };
}
const decideScope = (f, ownerId, clientKey, choiceId, extraScope = {}) => ({ scope: { manifestId: f.s.seed.manifestId, ownerId, clientKey, ...extraScope }, inputs: buildInputs('decide', f.s, { ownerId, clientKey, offer: f.offer, choiceId }) });
// One decision observed at its owner-lock (pause-after): the only mapped hit shared by write, replay and refusal paths.
const observeDecision = (ctx, f, scenarioId, child, ownerId, clientKey, choiceId, extraScope) => {
  const d = decideScope(f, ownerId, clientKey, choiceId, extraScope);
  return faultRun(ctx, f.s, { scenarioId, action: 'decide', txRole: 'decision', point: 'owner-lock', occurrence: 1, mode: 'pause-after', child, scope: d.scope, inputs: d.inputs });
};
const decisionDelta = (a, b) => [a.ops - b.ops, a.budget.operations - b.budget.operations, a.stages - b.stages, a.notices - b.notices];

async function a09(ctx) {
  requireCtx(ctx);
  const done = [];
  for (const order of ['first-wins', 'second-wins']) { // two different keys/choices at the same head, both winner orders
    const f = await admittedCampaign(ctx, `A09-${order}`, { decisionsA: 2 });
    if (f.offer.choiceIds.length < 2) refuse('absent-mapping', 'offer needs two distinct choices');
    const [k1, k2] = f.s.decisionKeys;
    const [c1, c2] = f.offer.choiceIds;
    const wFirst = order === 'first-wins';
    const mk = (key, choice, child) => ({ scenarioId: `A09-${order}`, txRole: 'decision', action: 'decide', child, ...decideScope(f, f.s.ownerA, key, choice) });
    const win = wFirst ? mk(k1, c1, 'client-1') : mk(k2, c2, 'client-2');
    const lose = wFirst ? mk(k2, c2, 'client-2') : mk(k1, c1, 'client-1');
    const loserKey = wFirst ? k2 : k1;
    const before = await snapshot(ctx, f.s, f.s.ownerA);
    await lockRace(ctx, f.s, { scenarioId: `A09-${order}`, ownerId: f.s.ownerA, winner: win, loser: lose }); // proves the ungranted Lock wait and winner PID among pg_blocking_pids
    const after = await snapshot(ctx, f.s, f.s.ownerA);
    expectEqual('winner: one decision op, one charge, one stage, one notice', decisionDelta(after, before), [1, 1, 1, 1]);
    expectEqual('loser unchanged: no operation for its key', (await snapshot(ctx, f.s, f.s.ownerA, loserKey)).ops, 0);
    done.push(order);
  }
  for (const point of ['decision-budget', 'decision-operation', 'decision-stage', 'decision-active', 'decision-notice']) { // each physical decision-* write exactly once for the winner
    for (let occurrence = 1; occurrence <= occurrencesOf(point); occurrence += 1) {
      const f = await admittedCampaign(ctx, `A09-${point}-${occurrence}`, { decisionsA: 1 });
      const before = await snapshot(ctx, f.s, f.s.ownerA);
      const d = decideScope(f, f.s.ownerA, f.s.decisionKeys[0], f.offer.choiceIds[0], point === 'decision-active' ? { campaignId: f.campaignId } : point === 'decision-notice' ? { operationId: f.operationId } : {});
      await faultRun(ctx, f.s, { scenarioId: `A09-${point}-${occurrence}`, action: 'decide', txRole: 'decision', point, occurrence, mode: 'pause-after', scope: d.scope, inputs: d.inputs }); // done() proves exactly one hit/forward
      expectEqual(`${point}#${occurrence} one decision effect`, decisionDelta(await snapshot(ctx, f.s, f.s.ownerA), before), [1, 1, 1, 1]);
      done.push(`${point}#${occurrence}`);
    }
  }
  return { checked: done.length };
}

async function a10(ctx) {
  requireCtx(ctx);
  const f = await admittedCampaign(ctx, 'A10', { decisionsA: 1, decisionsB: 1, crossKind: true });
  const [c1, c2] = f.offer.choiceIds;
  const key = f.s.decisionKeys[0];
  await observeDecision(ctx, f, 'A10-first', 'first', f.s.ownerA, key, c1);
  const committed = await snapshot(ctx, f.s, f.s.ownerA);
  const digest = await opDigest(ctx, f.s.ownerA, key);
  await observeDecision(ctx, f, 'A10-replay', 'replay', f.s.ownerA, key, c1); // exact replay: original receipt, zero writes
  expectEqual('exact replay: no new writes, same receipt row', [await snapshot(ctx, f.s, f.s.ownerA), await opDigest(ctx, f.s.ownerA, key)], [committed, digest]);
  if (c2 !== undefined && c2 !== c1) { // changed bytes under the same key: key-conflict, nothing probed or written
    await observeDecision(ctx, f, 'A10-changed', 'changed', f.s.ownerA, key, c2);
    expectEqual('changed bytes: unchanged', [await snapshot(ctx, f.s, f.s.ownerA), await opDigest(ctx, f.s.ownerA, key)], [committed, digest]);
  }
  await observeDecision(ctx, f, 'A10-cross-kind', 'cross-kind', f.s.ownerA, f.s.keys[0], c1); // opening key re-used as decision key
  expectEqual('cross-kind: unchanged', await snapshot(ctx, f.s, f.s.ownerA), committed);
  await observeDecision(ctx, f, 'A10-foreign', 'foreign', f.s.ownerB, f.s.decisionKeysB[0], c1); // foreign campaign concealed
  expectEqual('foreign/missing concealed: owner A unchanged, owner B no operation', [await snapshot(ctx, f.s, f.s.ownerA), (await snapshot(ctx, f.s, f.s.ownerB)).ops], [committed, 0]);
  return underived('A10 replay after head advance (head advance needs the Change-19 publication writer)');
}

async function a11(ctx) {
  requireCtx(ctx);
  const f = await admittedCampaign(ctx, 'A11', { decisionsA: 3 });
  const before = await snapshot(ctx, f.s, f.s.ownerA);
  const stale = { ...f.offer, sequence: f.offer.sequence + 1 };
  const d = decideScope({ ...f, offer: stale }, f.s.ownerA, f.s.decisionKeys[0], f.offer.choiceIds[0]);
  await faultRun(ctx, f.s, { scenarioId: 'A11-stale', action: 'decide', txRole: 'decision', point: 'owner-lock', occurrence: 1, mode: 'pause-after', scope: d.scope, inputs: d.inputs });
  expectEqual('stale base: zero charge/effect/refused writes', await snapshot(ctx, f.s, f.s.ownerA), before);
  return underived('A11 wrong offered choice/unsupported profile/no slot/no grant/exhausted sequence+budget (fixture inputs cannot build them; no permission or budget writer)');
}

async function a12(ctx) {
  requireCtx(ctx);
  const f = await admittedCampaign(ctx, 'A12', { decisionsA: 2 });
  const [k1, k2] = f.s.decisionKeys;
  await observeDecision(ctx, f, 'A12-first', 'first', f.s.ownerA, k1, f.offer.choiceIds[0]);
  // Terminal rejection of the decision op needs the controlled mark writer on the decision operation (mark-operation), never a direct SQL write.
  underived('A12 terminal rejected mark of the decision operation (stored campaign/mission/Binding tuple)');
  const consumed = await snapshot(ctx, f.s, f.s.ownerA);
  await observeDecision(ctx, f, 'A12-same', 'same', f.s.ownerA, k1, f.offer.choiceIds[0]);
  await observeDecision(ctx, f, 'A12-different', 'different', f.s.ownerA, k2, f.offer.choiceIds[0]);
  expectEqual('replay/replacement: no new decision-* writes, no reroll', await snapshot(ctx, f.s, f.s.ownerA), consumed);
  return { replays: 2 };
}

async function a13(ctx) {
  requireCtx(ctx);
  const f = await admittedCampaign(ctx, 'A13', { decisionsA: 1 });
  const before = await snapshot(ctx, f.s, f.s.ownerA);
  // permission-epoch controlled writer (txRole permission-write) has no registered child action: canChoose=false / revoke-not-visible unprovable.
  underived('A13 permission-epoch writer action (read-only grant, revoke read)');
  void before;
  return { campaignId: f.campaignId };
}

// A read hits a mapped fault point only for readCurrent (initial-selector-commit); every other read has none and is refused, never skipped.
async function readObserved(ctx, s, scenarioId, name, scope) {
  if (name !== 'readCurrent') refuse('absent-mapping', `${name}: no mapped fault point is hit by this read`);
  return faultRun(ctx, s, { scenarioId, action: 'read-current', txRole: 'current-selector-initial', point: 'initial-selector-commit', occurrence: 1, mode: 'pause-after', scope });
}

async function a14(ctx) {
  requireCtx(ctx);
  const { s, key, operationId } = await reserved(ctx, 'A14');
  const preparing = await snapshot(ctx, s, s.ownerA);
  const digest = await opDigest(ctx, s.ownerA, key);
  for (const name of ['readCurrent', 'readOperation', 'readScene', 'readHistory', 'listCampaigns']) {
    await readObserved(ctx, s, `A14-${name}`, name, { manifestId: s.seed.manifestId, ownerId: s.ownerA, operationId });
    expectEqual(`${name}: zero writes, no notice/wake`, [await snapshot(ctx, s, s.ownerA), await opDigest(ctx, s.ownerA, key)], [preparing, digest]);
  }
  return { reads: 5 };
}

const entries = [
  ['A01', 'a01-catalog', a01], ['A02', 'a02-owner-lock', a02], ['A03', 'a03-reserve-counts', a03], ['A04', 'a04-reserve-commit', a04],
  ['A05', 'a05-original-prep', a05], ['A06', 'a06-admit-rollback', a06], ['A07', 'a07-admit-commit', a07], ['A08', 'a08-start-bind-mark', a08],
  ['A09', 'a09-decision-owner-lock', a09], ['A10', 'a10-decision-replay-conflict', a10], ['A11', 'a11-decision-refusals', a11],
  ['A12', 'a12-consumed-slot', a12], ['A13', 'a13-read-only-grant', a13], ['A14', 'a14-collection-no-wake', a14],
];
export const scenarios = Object.freeze(entries.map(([id, owner, run]) => Object.freeze({ id, owner, points: SCENARIO_POINTS[id], run })));

/* --------------------------------------------------------------------------------------------- child entry */
const CHILD_ACTIONS = ['submit-opening', 'drive-opening', 'start', 'bind', 'mark', 'decide', 'read-current'];
async function childMain() {
  const init = await new Promise((resolve, reject) => {
    if (typeof process.send !== 'function') reject(new AdmissionRefusal('no-channel'));
    process.once('message', (m) => (m && m.type === 'd04-init' ? resolve(m.payload) : reject(new AdmissionRefusal('bad-init'))));
  });
  const channel = { send: (f) => process.send(f), on: (h) => process.on('message', h), off: (h) => process.off('message', h) };
  let pool = null;
  const run = (name) => async (ctx) => {
    const pg = (await import('pg')).default;
    pool = new pg.Pool({ ...init.config, max: 1 });
    ctx.registerPool(pool);
    const { drizzle } = await import('drizzle-orm/node-postgres');
    const { composeFixture } = await import('../../dist-test/fixture/composition.js');
    const fx = composeFixture({ db: drizzle(pool), seed: init.seed });
    const deadline = deadlineOf(20_000);
    const i = init.inputs;
    if (name === 'submit-opening') return fx.player.submitOpening(fx.actors.A, i.command, deadline);
    if (name === 'decide') return fx.player.submitDecision(fx.actors[i.actorLabel], i.command, deadline);
    if (name === 'read-current') return fx.player.readCurrent(fx.actors.A, i.request, deadline);
    if (name === 'drive-opening') {
      const { driverOrigin } = await import('../../dist-test/fixture/inputs.js');
      return fx.driver.driveOpening(driverOrigin(fx.registry, i.hostId), i.ref, deadline); // origin built in the owning (child) process
    }
    return fx.driver[name === 'start' ? 'reserveStart' : name]({ ...i.transition, deadline });
  };
  const actions = Object.fromEntries(CHILD_ACTIONS.map((a) => [a, run(a)]));
  try {
    await runControlledAction({ registration: init.registration, expectedTarget: { nonce: init.spec.scope.nonce }, actions, channel });
    if (pool) await pool.end();
    process.exitCode = 0;
  } catch { if (pool) { try { await pool.end(); } catch { /* owned */ } } process.exitCode = 1; }
}
function invokedAsChild() {
  try { return process.argv[2] === CHILD_FLAG && realpathSync(process.argv[1]) === realpathSync(MODULE_PATH); } catch { return false; }
}
if (invokedAsChild()) childMain();
