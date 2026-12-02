// D04-E1-20.T01 custody group scenarios C01-C12 (invocation/dispatch and terminal evidence; test-harness only; native execution NOT RUN).
// C13-C18 belong to T02 and are NOT in this file. Importing this module performs no action, no IO and reads no environment.
// It is executed only by run.mjs (`--group custody`) and, as a controlled child, only when forked by a scenario with the child
// marker argument. No production hook, no sleep ordering (barriers and bounded observation of the actual blocker only), no DB
// reset, no broad cleanup. Every fault runs through the closed controlled-child protocol (faults.mjs / child.mjs).
//
// REQUIRED ADAPTER (absent mapping, see ADAPTER_SPECIFIER): fixture staging, child action map and primary readback are NOT part of
// this file. One test-only module must supply exactly this contract; scenarios fail closed (typed `absent-mapping`) when missing:
//   stageCustody({client, manifest, nonce, label, variant}) ->
//       {ids:{ownerId, clientKey, operationId, campaignId, grantId, subjectId, invocationId, dispatchId, sceneId}, payload}
//       variants: 'live' | 'reserved' (Invocation reserved, no Dispatch) | 'dispatched' (Dispatch committed) | 'settled' |
//         'revoked-late' | 'fenced-late' (authority revoked/terminally fenced, late authentic evidence pending) |
//         'held' | 'crossed:<invocation|origin|request|dispatch|event-category|settlement-no-dispatch|undispatched-with-dispatch>'
//   childActions(payload, pool) -> closed map of: reserve-invocation, dispatch, replay-dispatch, settle, close-undispatched,
//       mark-uncertain, mark-uncertain-conflict, mark-uncertain-stale, mark-terminal, resurrect, permission-write, mount-write,
//       late-settlement, late-bind, late-undispatched; each (ctx) => Promise<void> declaring its own txRole through ctx.controller.
//       Expected typed refusals declared by the variant are swallowed by the action; anything else throws.
//   readPrimary(client, ids) -> exact counts with the keys in COUNT_KEYS (fresh primary read, never a cache)
//   expectedDelta({step}) -> exact count deltas; step in reserve|dispatch|settle|undispatched|mark-uncertain|mark-terminal|
//       late-settlement|late-bind|late-undispatched
//   readState(client, ids) -> {phase, disposition, invocationPending, viewVersion, disclosed, safeHeld}
//   readCapability(client, ids) -> {issued:boolean, burned:boolean}  (local one-shot capability ledger of the original child)
//   readRecords(client, ids) -> {invocationId, dispatchId, settlementId}  (three retained records; C01)
//   replayAfterReopen({client, staged, action, bytes:'exact'|'changed'}) -> {status:'replayed'|'refused', code, capability:{issued,burned}}
//   expirePermit(client, ids) / revokePermission(client, ids) / regrantPermission(client, ids)  (diagnostic-path primary mutation)
//   revokeMount(client, ids)  (only for C06 variants that need the unmapped `mount-epoch` writer; never called while unmapped)
//   connectionOf(client) -> {host, port, user, password, database}  (from the owned lease client, passed only over IPC)
import { fileURLToPath } from 'node:url';
import { realpathSync } from 'node:fs';
import { fork } from 'node:child_process';
import { POINT_TABLE, UNMAPPED_POINTS } from './faults.mjs';
import { runControlledAction, spawnControlledChild } from './child.mjs';

export const ADAPTER_SPECIFIER = './custody-adapter.mjs';
export const CHILD_MARKER = '--d04-custody-child';
export const COUNT_KEYS = Object.freeze(['invocation', 'dispatch', 'settlement', 'undispatched', 'effect', 'markEvent', 'markCustody', 'markView', 'permissionEpoch', 'mountEpoch', 'event', 'viewVersion', 'freshWork']);
const CROSSED = Object.freeze(['invocation', 'origin', 'request', 'dispatch', 'event-category', 'settlement-no-dispatch', 'undispatched-with-dispatch']);
const MARK_POINTS = Object.freeze(['mark-event', 'mark-custody', 'mark-view']);
const RACE_FAILURE = /fault-mismatch|child-not-clean|wrong-point-hit|child-exited-early|finished-count/;

export class CustodyProofError extends Error {
  constructor(code, detail) {
    super(detail ? `custody proof: ${code} (${detail})` : `custody proof: ${code}`);
    this.name = 'CustodyProofError';
    this.code = code;
  }
}
const fail = (code, detail) => { throw new CustodyProofError(code, detail); };
const must = (cond, code, detail) => { if (!cond) fail(code, detail); };

/** Never silently skip a named point: it must exist in POINT_TABLE and not be unmapped. */
export function requirePoint(id) {
  if (UNMAPPED_POINTS.some((u) => u.id === id)) fail('unmapped-point', id);
  if (!Object.hasOwn(POINT_TABLE, id)) fail('absent-point', id);
  return POINT_TABLE[id];
}

/* ------------------------------------------------------------------------------------------------ context */
async function loadAdapter() {
  try {
    return await import(new URL(ADAPTER_SPECIFIER, import.meta.url).href);
  } catch (error) {
    if (error && error.code === 'ERR_MODULE_NOT_FOUND') fail('absent-mapping', `${ADAPTER_SPECIFIER} fixture staging/actions/readback adapter`);
    throw error;
  }
}
const CORE_ADAPTER = Object.freeze(['stageCustody', 'childActions', 'readPrimary', 'expectedDelta', 'readState', 'readCapability', 'expirePermit', 'revokePermission', 'regrantPermission', 'connectionOf']);

async function openEnv(ctx, adapterLoader = loadAdapter) {
  must(ctx && typeof ctx === 'object', 'missing-context');
  must(ctx.diagnostic && typeof ctx.diagnostic.query === 'function', 'missing-diagnostic');
  must(ctx.lease !== undefined && ctx.lease !== null, 'missing-lease');
  must(typeof ctx.owner === 'string' && ctx.owner.length > 0, 'missing-owner');
  must(ctx.manifest && typeof ctx.manifest.nonce === 'string' && ctx.manifest.nonce.length > 0, 'missing-nonce');
  must(typeof ctx.reserveConnections === 'function' && typeof ctx.releaseConnections === 'function', 'missing-budget');
  const adapter = await adapterLoader();
  for (const fn of CORE_ADAPTER) must(typeof adapter[fn] === 'function', 'absent-mapping', `adapter.${fn}`);
  return { ctx, adapter, client: ctx.diagnostic, nonce: ctx.manifest.nonce, owner: ctx.owner };
}
const needAdapter = (env, names) => { for (const fn of names) must(typeof env.adapter[fn] === 'function', 'absent-mapping', `adapter.${fn}`); };

let actionSeq = 0;
const nextActionId = (scenarioId) => { actionSeq += 1; return `${scenarioId}-a${actionSeq}`; };

async function stage(env, label, variant = 'live') {
  const staged = await env.adapter.stageCustody({ client: env.client, manifest: env.ctx.manifest, nonce: env.nonce, label: `${env.owner}:${label}`, variant });
  const ids = staged?.ids;
  must(ids && ['ownerId', 'operationId', 'campaignId', 'invocationId'].every((k) => typeof ids[k] === 'string'), 'bad-stage');
  return staged;
}
const read = async (env, ids) => {
  const counts = await env.adapter.readPrimary(env.client, ids);
  for (const k of COUNT_KEYS) must(Number.isInteger(counts?.[k]) && counts[k] >= 0, 'bad-readback', k);
  return Object.freeze({ ...counts });
};
function assertDelta(pre, post, delta, what) {
  for (const k of COUNT_KEYS) must(post[k] - pre[k] === (delta[k] ?? 0), 'count-mismatch', `${what}:${k} ${pre[k]}->${post[k]} expected ${delta[k] ?? 0}`);
}
const assertSame = (pre, post, what) => assertDelta(pre, post, {}, what);
const delta = (env, step) => { const d = env.adapter.expectedDelta({ step }); must(d && typeof d === 'object', 'bad-delta', step); return d; };

/* --------------------------------------------------------------------------------------- controlled child run */
async function runFault(env, staged, scenarioId, sp, expect, onHit = async () => {}) {
  env.ctx.reserveConnections(1);
  const actionId = nextActionId(scenarioId);
  const full = {
    actionId, scenarioId, childId: `${scenarioId}-c${actionSeq}`, action: sp.action, txRole: sp.txRole, point: sp.point,
    occurrence: sp.occurrence, mode: sp.mode, scope: { nonce: env.nonce, ...sp.scope },
  };
  requirePoint(full.point);
  const waiters = [];
  const handle = spawnControlledChild({
    fork, modulePath: fileURLToPath(import.meta.url), args: [CHILD_MARKER],
    options: { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] },
    onFrame: (frame) => { for (const w of waiters.splice(0)) w(frame); },
  });
  env.ctx.track({ kill: () => handle.kill() });
  const next = (pred) => new Promise((resolve, reject) => {
    const seen = handle.frames.find((f) => pred(f) && !f.__taken);
    if (seen !== undefined) { seen.__taken = true; resolve(seen); return; }
    const check = (frame) => { if (pred(frame) && !frame.__taken) { frame.__taken = true; resolve(frame); } else waiters.push(check); };
    waiters.push(check);
    handle.waitExit().then((x) => reject(new CustodyProofError('child-exited-early', String(x.code))));
  });
  try {
    handle.child.send({ kind: 'd04-connect', connection: env.adapter.connectionOf(env.client), payload: staged.payload, registration: {
      host: env.owner, purpose: 'custody', subject: staged.ids.subjectId, generation: sp.generation ?? 1, childId: full.childId,
    }, nonce: env.nonce });
    handle.send({ type: 'arm', actionId, spec: full });
    await next((f) => f.type === 'armed' && f.actionId === actionId);
    const wantHits = full.mode === 'pause-before-and-after' ? 2 : full.mode.startsWith('pause') ? 1 : 0;
    for (let i = 0; i < wantHits; i += 1) {
      const hit = await next((f) => f.type === 'hit' && f.actionId === actionId);
      must(hit.point === full.point && hit.occurrence === full.occurrence && hit.txRole === full.txRole, 'wrong-hit', `${hit.point}#${hit.occurrence}`);
      await (onHit ?? (async () => {}))(hit, { pid: hit.backendPid });
      handle.send({ type: 'release', actionId, barrierId: hit.barrierId });
    }
    const exit = await handle.waitExit();
    must(exit.reaped === true && exit.violation === null && exit.code === 0 && exit.signal === null, 'child-not-clean', `${exit.code}/${exit.signal}/${exit.violation?.code ?? ''}`);
    const fin = handle.frames.filter((f) => f.type === 'finished' && f.actionId === actionId);
    must(fin.length === 1, 'finished-count', String(fin.length));
    const f = fin[0];
    must(f.errorCategory === null, 'fault-mismatch', f.errorCategory);
    must(f.matched === 1 && f.points.length === 1 && f.points[0].point === full.point && f.points[0].occurrence === full.occurrence, 'wrong-point-hit');
    must(f.forwarded === (full.mode === 'commit-before-forward' ? 0 : 1), 'wrong-forward-count', String(f.forwarded));
    if (full.mode === 'rollback-after') must(f.rollbacks >= 1 && f.commits === 0, 'rollback-not-actual');
    if (full.mode.startsWith('commit-')) {
      must(f.releases.length === 1 && f.releases[0] === true, 'release-true-missing');
      must(f.commits === (full.mode === 'commit-after-forward' ? 1 : 0), 'wrong-commit-count', String(f.commits));
    }
    const hits = handle.frames.filter((x) => x.type === 'hit');
    if (expect?.exactHits !== undefined) must(hits.length === expect.exactHits, 'hit-count', String(hits.length));
    return { hits, finished: f };
  } finally {
    env.ctx.releaseConnections(1);
  }
}

const SCOPE_BY_POINT = Object.freeze({
  'owner-lock': ['ownerId'], 'mount-lock': ['ownerId', 'grantId'], invocation: ['operationId'], dispatch: ['operationId'], settlement: ['operationId'],
  undispatched: ['operationId'], bind: ['operationId'], 'mark-event': ['operationId'], 'mark-custody': ['operationId'], 'mark-view': ['campaignId'],
  'mark-operation': ['id', 'ownerId'], 'permission-epoch': ['ownerId'], commit: [], 'final-clock': [],
});
function scopeFor(point, ids) {
  const keys = SCOPE_BY_POINT[point];
  must(keys !== undefined, 'absent-scope', point);
  const src = { ...ids, id: ids.operationId };
  return Object.fromEntries(keys.map((k) => [k, src[k]]));
}
const spec = (action, txRole, point, occurrence, mode, ids) => ({ action, txRole, point, occurrence, mode, scope: scopeFor(point, ids) });

/* ------------------------------------------------------------------------------------------------ blocker */
async function awaitBlocked(env, holderPid, rounds = 200) {
  for (let i = 0; i < rounds; i += 1) {
    const r = await env.client.query('SELECT pid FROM pg_stat_activity WHERE wait_event_type = $1 AND $2 = ANY(pg_blocking_pids(pid))', ['Lock', holderPid]);
    if (r.rows.length === 1) return r.rows[0].pid;
    must(r.rows.length === 0, 'multiple-blocked');
    await new Promise((res) => setImmediate(res));
  }
  return fail('no-blocker-observed', String(holderPid));
}

/**
 * Two-child race, deterministic by actual lock wait: the holder pauses after its owner-lock, the racer is started and the diagnostic
 * proves the racer's actual blocker PID is the holder; only then the holder is released. racerLoses=true means the racer's own write
 * point is never reached (matched 0 => typed child failure is REQUIRED); otherwise the racer must complete cleanly.
 */
async function race(env, st, id, holder, racer, racerLoses, during = async () => {}) {
  env.ctx.reserveConnections(1); // second concurrent child (the first reserves its own inside runFault)
  try {
    let racerRun;
    await runFault(env, st, id, holder, { exactHits: 1 }, async (hit) => {
      racerRun = runFault(env, st, id, racer, {}, async () => {});
      racerRun.catch(() => {}); // observed below; avoid unhandled rejection while the blocker is being proved
      const blocked = await awaitBlocked(env, hit.backendPid);
      must(blocked !== hit.backendPid, 'self-block');
      await during(blocked);
    });
    must(racerRun !== undefined, 'racer-not-started');
    let racerFailed = false;
    try { await racerRun; } catch (error) {
      must(error instanceof CustodyProofError && RACE_FAILURE.test(error.code), 'racer-unexpected', error?.message);
      racerFailed = true;
    }
    must(racerFailed === racerLoses, racerLoses ? 'loser-not-denied' : 'winner-denied');
  } finally {
    env.ctx.releaseConnections(1);
  }
}

/** Replay/lock-only probe: owner-lock pause-after of a refused or replayed action; caller asserts zero writes. */
const lockProbe = (env, st, id, action, txRole, onHit) => runFault(env, st, id, spec(action, txRole, 'owner-lock', 1, 'pause-after', st.ids), { exactHits: 1 }, onHit);

/* --------------------------------------------------------------------------------------------- scenarios */
async function C01(ctx) {
  const env = await openEnv(ctx);
  needAdapter(env, ['readRecords']);
  const st = await stage(env, 'c01', 'live');
  const pre = await read(env, st.ids);
  await runFault(env, st, 'C01', spec('reserve-invocation', 'invocation-reserve', 'invocation', 1, 'pause-after', st.ids), { exactHits: 1 }, async () => {
    assertSame(pre, await read(env, st.ids), 'uncommitted-invocation');
  });
  const reserved = await read(env, st.ids);
  assertDelta(pre, reserved, delta(env, 'reserve'), 'invocation-committed');
  const cap = await env.adapter.readCapability(env.client, st.ids);
  must(cap.issued === true && cap.burned === false, 'one-local-capability-after-confirmed-commit');
  await runFault(env, st, 'C01', spec('dispatch', 'dispatch', 'dispatch', 1, 'pause-after', st.ids), { exactHits: 1 }, async () => {
    assertSame(reserved, await read(env, st.ids), 'uncommitted-dispatch');
  });
  const dispatched = await read(env, st.ids);
  assertDelta(reserved, dispatched, delta(env, 'dispatch'), 'dispatch-committed-same-tx-observation');
  must(dispatched.dispatch === reserved.dispatch + 1 && dispatched.effect === reserved.effect + 1, 'dispatch-and-effect-exactly-one');
  await runFault(env, st, 'C01', spec('settle', 'settlement', 'settlement', 1, 'pause-after', st.ids), { exactHits: 1 });
  const settled = await read(env, st.ids);
  assertDelta(dispatched, settled, delta(env, 'settle'), 'settlement-exact-dispatch');
  const rec = await env.adapter.readRecords(env.client, st.ids);
  must(rec && new Set([rec.invocationId, rec.dispatchId, rec.settlementId]).size === 3 && Object.values(rec).every((v) => typeof v === 'string' && v.length > 0), 'three-records-not-distinct');
  return { id: 'C01', invocation: 1, dispatch: 1, settlement: 1 };
}

async function C02(ctx) {
  const env = await openEnv(ctx);
  needAdapter(env, ['replayAfterReopen']);
  requirePoint('commit');
  const out = [];
  for (const mode of ['commit-before-forward', 'commit-after-forward']) {
    const st = await stage(env, `c02-${mode}`, 'live');
    const pre = await read(env, st.ids);
    await runFault(env, st, 'C02', spec('reserve-invocation', 'invocation-reserve', 'commit', 1, mode, st.ids), { exactHits: 0 });
    const observed = await read(env, st.ids); // fresh primary observation of the unknown COMMIT
    if (mode === 'commit-before-forward') assertSame(pre, observed, 'unknown-rolled-back');
    else assertDelta(pre, observed, delta(env, 'reserve'), 'unknown-committed');
    const cap = await env.adapter.readCapability(env.client, st.ids);
    must(cap.issued === false, 'capability-issued-after-unknown-commit', mode); // never inferred from an unknown COMMIT
    const replay = await env.adapter.replayAfterReopen({ client: env.client, staged: st, action: 'reserve-invocation', bytes: 'exact' });
    must(replay && replay.capability && replay.capability.issued === false, 'reissued-after-reopen', mode);
    assertSame(observed, await read(env, st.ids), `exact-replay-no-reissue ${mode}`);
    out.push(mode);
  }
  return { id: 'C02', branches: out.length };
}

async function C03(ctx) {
  const env = await openEnv(ctx);
  requirePoint('commit');
  const out = [];
  for (const mode of ['commit-before-forward', 'commit-after-forward']) {
    const st = await stage(env, `c03-${mode}`, 'reserved');
    const pre = await read(env, st.ids);
    await runFault(env, st, 'C03', spec('dispatch', 'dispatch', 'commit', 1, mode, st.ids), { exactHits: 0 });
    // primary observation only after the original locks: owner-lock acquired by a lock-only replay, then exact primary read
    await lockProbe(env, st, 'C03', 'replay-dispatch', 'dispatch', null);
    const post = await read(env, st.ids);
    if (mode === 'commit-before-forward') assertSame(pre, post, 'dispatch-absent');
    else assertDelta(pre, post, delta(env, 'dispatch'), 'dispatch-committed');
    must(post.dispatch - pre.dispatch === post.effect - pre.effect && post.dispatch - pre.dispatch <= 1, 'duplicate-or-model-only-effect', mode);
    out.push({ mode, dispatch: post.dispatch - pre.dispatch });
  }
  return { id: 'C03', branches: out };
}

async function C04(ctx) {
  const env = await openEnv(ctx);
  const st = await stage(env, 'c04', 'reserved');
  const pre = await read(env, st.ids);
  await runFault(env, st, 'C04', spec('dispatch', 'dispatch', 'dispatch', 1, 'rollback-after', st.ids), { exactHits: 0 });
  assertSame(pre, await read(env, st.ids), 'no-committed-dispatch');
  const cap = await env.adapter.readCapability(env.client, st.ids);
  must(cap.burned === true, 'capability-not-burned');
  await lockProbe(env, st, 'C04', 'replay-dispatch', 'dispatch', null); // a later attempt takes the lock and executes nothing
  assertSame(pre, await read(env, st.ids), 'later-execution');
  return { id: 'C04', burned: true };
}

async function revokeVariant(env, id, label, kind, order) {
  const st = await stage(env, `${id.toLowerCase()}-${label}-${order}`, 'reserved');
  const pre = await read(env, st.ids);
  const dispatchWins = order === 'dispatch-wins';
  const dispatchSpec = spec('dispatch', 'dispatch', 'dispatch', 1, 'pause-after', st.ids);
  const lockPoint = kind === 'mount' ? 'mount-lock' : 'owner-lock';
  const writePoint = kind === 'mount' ? 'mount-epoch' : 'permission-epoch';
  const revokeSpec = spec(kind === 'mount' ? 'mount-write' : 'permission-write', kind === 'mount' ? 'mount-write' : 'permission-write', writePoint === 'mount-epoch' ? 'owner-lock' : writePoint, 1, 'pause-after', st.ids);
  const holderSpec = dispatchWins ? { ...spec('dispatch', 'dispatch', lockPoint, 1, 'pause-after', st.ids) } : { ...spec(revokeSpec.action, revokeSpec.txRole, 'owner-lock', 1, 'pause-after', st.ids) };
  await race(env, st, id, holderSpec, dispatchWins ? revokeSpec : dispatchSpec, !dispatchWins);
  const post = await read(env, st.ids);
  if (dispatchWins) {
    must(post.dispatch === pre.dispatch + 1 && post.effect === pre.effect + 1, 'earlier-dispatch-not-exactly-one');
    must(post[kind === 'mount' ? 'mountEpoch' : 'permissionEpoch'] === pre[kind === 'mount' ? 'mountEpoch' : 'permissionEpoch'] + 1, 'revoke-not-after-dispatch');
  } else {
    must(post.dispatch === pre.dispatch && post.effect === pre.effect, 'denial-won-but-dispatch-exists'); // zero fresh effect
  }
  return post;
}

async function C05(ctx) {
  const env = await openEnv(ctx);
  requirePoint('owner-lock');
  requirePoint('permission-epoch');
  for (const order of ['dispatch-wins', 'revoke-wins']) await revokeVariant(env, 'C05', 'permission', 'permission', order);
  // revoke/regrant ABA after reservation: the exact reserved invocation must not dispatch under the regranted epoch
  const st = await stage(env, 'c05-aba', 'reserved');
  const pre = await read(env, st.ids);
  await env.adapter.revokePermission(env.client, st.ids);
  await env.adapter.regrantPermission(env.client, st.ids);
  const mid = await read(env, st.ids);
  must(mid.permissionEpoch >= pre.permissionEpoch + 2, 'aba-epoch-not-advanced');
  await lockProbe(env, st, 'C05', 'dispatch', 'dispatch', async () => { assertSame(mid, await read(env, st.ids), 'aba-refusal-at-lock'); });
  const post = await read(env, st.ids);
  must(post.dispatch === pre.dispatch && post.effect === pre.effect, 'aba-dispatched');
  return { id: 'C05', orders: 2, aba: true };
}

async function C06(ctx) {
  const env = await openEnv(ctx);
  requirePoint('owner-lock');
  requirePoint('mount-lock');
  const recorded = [];
  // proved positive: dispatch holds the actual mount lock inside its actual tx (mapped point)
  {
    const st = await stage(env, 'c06-mount-lock', 'reserved');
    const pre = await read(env, st.ids);
    await runFault(env, st, 'C06', spec('dispatch', 'dispatch', 'mount-lock', 1, 'pause-after', st.ids), { exactHits: 1 }, async () => { assertSame(pre, await read(env, st.ids), 'uncommitted-at-mount-lock'); });
    assertDelta(pre, await read(env, st.ids), delta(env, 'dispatch'), 'mount-lock-dispatch');
    recorded.push({ variant: 'mount-lock-dispatch', status: 'proved' });
  }
  needAdapter(env, ['revokeMount']);
  for (const variant of ['dispatch-wins', 'revoke-wins', 'revoke-regrant-aba']) {
    try {
      requirePoint('mount-epoch'); // typed unmapped-point, never substituted by permission-epoch
      if (variant === 'revoke-regrant-aba') fail('unproved-mount-aba');
      await revokeVariant(env, 'C06', 'mount', 'mount', variant);
      recorded.push({ variant, status: 'proved' });
    } catch (error) {
      if (error instanceof CustodyProofError && error.code === 'unmapped-point') recorded.push({ variant, status: 'unmapped-point' });
      else throw error;
    }
  }
  must(recorded.filter((r) => r.status === 'proved').length >= 1, 'mount-proof-incomplete');
  return { id: 'C06', variants: recorded };
}

async function markTrace(env, id, label, variant, action) {
  // exact physical mark-* statements, one barrier each (a mark writes event, custody and view exactly once)
  for (const point of MARK_POINTS) {
    requirePoint(point);
    const st = await stage(env, `${label}-${point}`, variant);
    const pre = await read(env, st.ids);
    await runFault(env, st, id, spec(action, 'mark', point, 1, 'pause-after', st.ids), { exactHits: 1 }, async () => { assertSame(pre, await read(env, st.ids), `uncommitted-at-${point}`); });
    assertDelta(pre, await read(env, st.ids), delta(env, action), `${point}-committed`);
  }
}

async function C07(ctx) {
  const env = await openEnv(ctx);
  requirePoint('owner-lock');
  for (const order of ['mark-wins', 'dispatch-wins']) {
    const st = await stage(env, `c07-${order}`, 'reserved');
    const pre = await read(env, st.ids);
    const mark = spec('mark-uncertain', 'mark', 'mark-custody', 1, 'pause-after', st.ids);
    const dispatch = spec('dispatch', 'dispatch', 'dispatch', 1, 'pause-after', st.ids);
    if (order === 'mark-wins') await race(env, st, 'C07', spec('mark-uncertain', 'mark', 'owner-lock', 1, 'pause-after', st.ids), dispatch, true);
    else await race(env, st, 'C07', spec('dispatch', 'dispatch', 'owner-lock', 1, 'pause-after', st.ids), mark, false);
    const post = await read(env, st.ids);
    const state = await env.adapter.readState(env.client, st.ids);
    if (order === 'mark-wins') must(post.dispatch === pre.dispatch, 'dispatch-after-uncertainty');
    else must(post.dispatch === pre.dispatch + 1 && post.effect === pre.effect + 1, 'earlier-dispatch-not-exactly-one');
    must(state.invocationPending === true && state.safeHeld === false, 'fabricated-safe-held-with-pending-invocation', order);
  }
  await markTrace(env, 'C07', 'c07-trace', 'held', 'mark-uncertain');
  return { id: 'C07', orders: 2 };
}

async function C08(ctx) {
  const env = await openEnv(ctx);
  requirePoint('owner-lock');
  // fence first: no post-fence dispatch; only terminally fenced absent-Dispatch closure
  {
    const st = await stage(env, 'c08-fence-wins', 'reserved');
    const pre = await read(env, st.ids);
    await race(env, st, 'C08', spec('mark-terminal', 'mark', 'owner-lock', 1, 'pause-after', st.ids), spec('dispatch', 'dispatch', 'dispatch', 1, 'pause-after', st.ids), true);
    const fenced = await read(env, st.ids);
    must(fenced.dispatch === pre.dispatch && fenced.effect === pre.effect, 'dispatch-after-terminal-fence');
    await runFault(env, st, 'C08', spec('close-undispatched', 'close-undispatched', 'undispatched', 1, 'pause-after', st.ids), { exactHits: 1 });
    const closed = await read(env, st.ids);
    assertDelta(fenced, closed, delta(env, 'undispatched'), 'closed-undispatched');
    must(closed.settlement === fenced.settlement, 'settlement-without-dispatch');
  }
  // dispatch first: exact observed settlement only, never a closure of an existing Dispatch
  {
    const st = await stage(env, 'c08-dispatch-wins', 'reserved');
    const pre = await read(env, st.ids);
    await race(env, st, 'C08', spec('dispatch', 'dispatch', 'owner-lock', 1, 'pause-after', st.ids), spec('mark-terminal', 'mark', 'mark-event', 1, 'pause-after', st.ids), false);
    const after = await read(env, st.ids);
    must(after.dispatch === pre.dispatch + 1 && after.effect === pre.effect + 1, 'earlier-dispatch-not-exactly-one');
    await runFault(env, st, 'C08', spec('settle', 'settlement', 'settlement', 1, 'pause-after', st.ids), { exactHits: 1 });
    const settled = await read(env, st.ids);
    assertDelta(after, settled, delta(env, 'settle'), 'exact-observed-settlement');
    must(settled.undispatched === after.undispatched, 'undispatched-closure-with-dispatch');
  }
  await markTrace(env, 'C08', 'c08-trace', 'held', 'mark-terminal');
  return { id: 'C08', orders: 2 };
}

async function C09(ctx) {
  const env = await openEnv(ctx);
  requirePoint('final-clock');
  const cases = [['owner-lock', 'owner-lock wait'], ['dispatch', 'after dispatch write'], ['final-clock', 'final clock']];
  for (const [point, label] of cases) {
    const st = await stage(env, `c09-${point}`, 'reserved');
    const pre = await read(env, st.ids);
    await runFault(env, st, 'C09', spec('dispatch', 'dispatch', point, 1, 'pause-after', st.ids), { exactHits: 1 }, async () => {
      await env.adapter.expirePermit(env.client, st.ids); // actual DB clock crosses expiry while the tx is paused
    });
    assertSame(pre, await read(env, st.ids), `expired ${label}`); // whole tx rolled back: zero committed Dispatch/effect
    const cap = await env.adapter.readCapability(env.client, st.ids);
    must(cap.burned === true, 'token-not-burned', label);
  }
  // actual owner-lock wait: a second child blocks on the first child's lock, expiry crosses while it waits
  {
    const st = await stage(env, 'c09-lock-wait', 'reserved');
    const pre = await read(env, st.ids);
    await race(env, st, 'C09', spec('permission-write', 'permission-write', 'owner-lock', 1, 'pause-after', st.ids), spec('dispatch', 'dispatch', 'dispatch', 1, 'pause-after', st.ids), true, async () => { await env.adapter.expirePermit(env.client, st.ids); });
    const post = await read(env, st.ids);
    must(post.dispatch === pre.dispatch && post.effect === pre.effect, 'expired-wait-dispatched');
  }
  return { id: 'C09', variants: cases.length + 1 };
}

async function C10(ctx) {
  const env = await openEnv(ctx);
  needAdapter(env, ['replayAfterReopen']);
  for (const field of CROSSED) {
    const st = await stage(env, `c10-${field}`, `crossed:${field}`);
    const pre = await read(env, st.ids);
    const action = field === 'settlement-no-dispatch' ? 'settle' : field === 'undispatched-with-dispatch' ? 'close-undispatched' : 'dispatch';
    const txRole = action === 'settle' ? 'settlement' : action === 'close-undispatched' ? 'close-undispatched' : 'dispatch';
    await lockProbe(env, st, 'C10', action, txRole, async () => { assertSame(pre, await read(env, st.ids), `refusal-at-lock ${field}`); });
    assertSame(pre, await read(env, st.ids), `refused ${field}`); // zero new custody writes
  }
  // exact replay vs changed bytes after reopen against an already settled custody
  const st = await stage(env, 'c10-replay', 'settled');
  const pre = await read(env, st.ids);
  const exact = await env.adapter.replayAfterReopen({ client: env.client, staged: st, action: 'settle', bytes: 'exact' });
  must(exact && exact.status === 'replayed', 'exact-replay-not-replayed');
  assertSame(pre, await read(env, st.ids), 'exact-replay-writes');
  const changed = await env.adapter.replayAfterReopen({ client: env.client, staged: st, action: 'settle', bytes: 'changed' });
  must(changed && changed.status === 'refused' && typeof changed.code === 'string' && changed.code.length > 0, 'changed-bytes-not-refused');
  assertSame(pre, await read(env, st.ids), 'changed-bytes-writes');
  return { id: 'C10', crossed: CROSSED.length };
}

async function C11(ctx) {
  const env = await openEnv(ctx);
  const late = [
    ['revoked-late', 'late-settlement', 'settlement', 'settlement', 'late-settlement'],
    ['revoked-late', 'late-bind', 'bind', 'bind', 'late-bind'],
    ['fenced-late', 'late-settlement', 'settlement', 'settlement', 'late-settlement'],
    ['fenced-late', 'late-undispatched', 'close-undispatched', 'undispatched', 'late-undispatched'],
    ['fenced-late', 'late-bind', 'bind', 'bind', 'late-bind'],
  ];
  for (const [variant, action, txRole, point, step] of late) {
    requirePoint(point);
    const st = await stage(env, `c11-${variant}-${action}`, variant);
    const pre = await read(env, st.ids);
    const preState = await env.adapter.readState(env.client, st.ids);
    await runFault(env, st, 'C11', spec(action, txRole, point, 1, 'pause-after', st.ids), { exactHits: 1 });
    const post = await read(env, st.ids);
    assertDelta(pre, post, delta(env, step), `${variant}:${action}`); // evidence rows only
    must(post.markEvent === pre.markEvent && post.markCustody === pre.markCustody && post.markView === pre.markView && post.viewVersion === pre.viewVersion, 'mark-or-view-version-changed', `${variant}:${action}`);
    must(post.freshWork === pre.freshWork && post.dispatch === pre.dispatch && post.effect === pre.effect, 'fresh-work', `${variant}:${action}`);
    const state = await env.adapter.readState(env.client, st.ids);
    must(state.disclosed === false && state.phase === preState.phase && state.disposition === preState.disposition, 'disclosure-or-phase-change', `${variant}:${action}`);
  }
  return { id: 'C11', variants: late.length };
}

async function C12(ctx) {
  const env = await openEnv(ctx);
  requirePoint('mark-operation');
  const st = await stage(env, 'c12', 'held');
  const v0 = await read(env, st.ids);
  const probe = (action, txRole, what, onSame) => lockProbe(env, st, 'C12', action, txRole, async () => { assertSame(onSame, await read(env, st.ids), `refusal-at-lock ${what}`); });
  // held -> uncertain in the same phase: exact mark-event/custody/view once each
  await runFault(env, st, 'C12', spec('mark-uncertain', 'mark', 'mark-custody', 1, 'pause-after', st.ids), { exactHits: 1 });
  const m1 = await read(env, st.ids);
  assertDelta(v0, m1, delta(env, 'mark-uncertain'), 'held-to-uncertain');
  must(m1.markEvent === v0.markEvent + 1 && m1.markCustody === v0.markCustody + 1 && m1.markView === v0.markView + 1 && m1.viewVersion > v0.viewVersion, 'mark-counts');
  // latest exact replay: no mutation
  await probe('mark-uncertain', 'mark', 'latest-replay', m1);
  assertSame(m1, await read(env, st.ids), 'latest-exact-replay-mutated');
  // differing same disposition conflicts; a stale (not-latest) mark is refused before CAS; both mutate nothing
  await probe('mark-uncertain-conflict', 'mark', 'conflict', m1);
  assertSame(m1, await read(env, st.ids), 'conflicting-same-disposition');
  await probe('mark-uncertain-stale', 'mark', 'stale-before-cas', m1);
  assertSame(m1, await read(env, st.ids), 'stale-mark-reached-cas');
  // terminal mark, then no resurrection or new completion; versions compare monotone
  await runFault(env, st, 'C12', spec('mark-terminal', 'mark', 'mark-view', 1, 'pause-after', st.ids), { exactHits: 1 });
  const t = await read(env, st.ids);
  assertDelta(m1, t, delta(env, 'mark-terminal'), 'terminal-mark');
  must(t.viewVersion > m1.viewVersion, 'view-version-not-monotone');
  await probe('resurrect', 'complete', 'resurrection', t);
  const fin = await read(env, st.ids);
  assertSame(t, fin, 'resurrected-after-terminal');
  const state = await env.adapter.readState(env.client, st.ids);
  must(state.viewVersion === fin.viewVersion, 'state-version-mismatch');
  return { id: 'C12', marks: 2 };
}

const def = (id, owner, points, run) => Object.freeze({ id, owner, points: Object.freeze(points), run });
export const scenarios = Object.freeze([
  def('C01', 'cus-c01', ['invocation', 'dispatch', 'settlement'], C01),
  def('C02', 'cus-c02', ['commit'], C02),
  def('C03', 'cus-c03', ['commit', 'owner-lock'], C03),
  def('C04', 'cus-c04', ['dispatch', 'owner-lock'], C04),
  def('C05', 'cus-c05', ['owner-lock', 'permission-epoch', 'dispatch'], C05),
  def('C06', 'cus-c06', ['owner-lock', 'mount-lock', 'mount-epoch', 'dispatch'], C06),
  def('C07', 'cus-c07', ['owner-lock', 'dispatch', ...MARK_POINTS], C07),
  def('C08', 'cus-c08', ['owner-lock', 'dispatch', 'mark-event', 'mark-custody', 'mark-view', 'undispatched', 'settlement'], C08),
  def('C09', 'cus-c09', ['owner-lock', 'dispatch', 'final-clock'], C09),
  def('C10', 'cus-c10', ['owner-lock'], C10),
  def('C11', 'cus-c11', ['settlement', 'bind', 'undispatched'], C11),
  def('C12', 'cus-c12', ['owner-lock', 'mark-operation', 'mark-custody', 'mark-view'], C12),
]);
export const __testing = Object.freeze({ openEnv, requirePoint, race });

/* ---------------------------------------------------------------------------------------------- child entry */
// Runs only when this very file is the forked child entry carrying the marker argument. Credentials arrive solely over
// the owned IPC channel from the parent's lease connection parameters (never environment, never argv).
async function childMain() {
  const raw = await new Promise((resolve) => process.once('message', resolve));
  if (!raw || raw.kind !== 'd04-connect') process.exit(2);
  const adapter = await loadAdapter();
  const pg = (await import('pg')).default;
  const pool = new pg.Pool({ ...raw.connection, max: 1, connectionTimeoutMillis: 5000 });
  const actions = adapter.childActions(raw.payload, pool);
  const wrapped = Object.fromEntries(Object.entries(actions).map(([name, fn]) => [name, async (ctx) => { ctx.registerPool(pool); try { await fn(ctx); } finally { await pool.end().catch(() => {}); } }]));
  const channel = { send: (f) => process.send(f), on: (h) => process.on('message', h), off: (h) => process.off('message', h) };
  await runControlledAction({ registration: raw.registration, expectedTarget: { nonce: raw.nonce }, actions: wrapped, channel });
}

function invokedAsChild() {
  try {
    return process.argv.includes(CHILD_MARKER) && Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}
if (invokedAsChild()) {
  childMain().then(() => { process.exitCode = 0; process.disconnect?.(); }, () => { process.exitCode = 1; process.disconnect?.(); });
}
