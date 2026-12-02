// D04-E1-19.T01 publication group scenarios B01-B08 (test-harness only; native execution NOT RUN).
// Importing this module performs no action, no IO and reads no environment. It is executed only by run.mjs
// (`--group publication`) and, as a controlled child, only when forked by a scenario with the child marker argument.
// No production hook, no sleep ordering (barriers and bounded observation of the actual blocker only), no DB reset,
// no broad cleanup. Every fault runs through the closed controlled-child protocol (faults.mjs / child.mjs).
//
// REQUIRED ADAPTER (absent mapping, see ADAPTER_SPECIFIER): the fixture-side staging, child action map and primary
// readback are NOT part of this file. They must be supplied by one test-only module with exactly this contract; the
// scenarios fail closed (typed `absent-mapping`) when it is missing:
//   stageSubject({client, manifest, nonce, label, kind, fact, generation, variant}) ->
//       {ids:{ownerId, clientKey, operationId, campaignId, libraryId, rootId, grantId, permitId, subjectId, sceneId}, payload}
//   childActions(payload, pool) -> closed map of: publish, recovery-publish, recovery-prepare, ordinary-prepare,
//       permission-write, replay-publish, each (ctx) => Promise<void> declaring its own txRole through ctx.controller
//   readPrimary(client, ids) -> exact counts object with the keys in COUNT_KEYS (fresh primary read, never a cache)
//   expectedDelta({fact, recovery, generation}) -> exact count deltas for one published result
//   expirePermit(client, ids) / revokePermission(client, ids)  (diagnostic-path primary mutation, test-only)
//   connectionOf(client) -> {host, port, user, password, database}  (from the owned lease client, passed only over IPC)
import { fileURLToPath } from 'node:url';
import { realpathSync } from 'node:fs';
import { fork } from 'node:child_process';
import { POINT_TABLE, UNMAPPED_POINTS } from './faults.mjs';
import { runControlledAction, spawnControlledChild } from './child.mjs';

export const ADAPTER_SPECIFIER = './publication-adapter.mjs';
export const CHILD_MARKER = '--d04-publication-child';
export const COUNT_KEYS = Object.freeze(['result', 'prepared', 'root', 'member', 'revision', 'scene', 'receipt', 'selector', 'permitReserved', 'permitConsumed', 'permitRetired', 'terminalMark', 'notice']);
const WRITE_POINTS = Object.freeze(['adopt-revision', 'adopt-root', 'adopt-receipt', 'adopt-stage', 'publish-scene', 'publish-operation', 'publish-head']);
// Source-derived physical occurrence counts per point in one successful publish (verified by the n+1 overrun probe).
const OCCURRENCES = Object.freeze({ plain: { 'adopt-revision': 1 }, fact: { 'adopt-revision': 2 } });
const occurrencesOf = (point, fact) => (fact ? OCCURRENCES.fact : OCCURRENCES.plain)[point] ?? 1;
const CROSSED_FIELDS = Object.freeze(['scope', 'start', 'run', 'invocation', 'request', 'dispatch', 'settlement', 'result', 'event', 'terminal', 'body', 'seal', 'prep', 'stage', 'fence', 'handle', 'plan', 'fact', 'foreign-tx']);
const PREP_REFUSALS = Object.freeze(['expired', 'revoked', 'regrant', 'crossed-host', 'crossed-slot', 'crossed-subject', 'crossed-purpose', 'crossed-version', 'crossed-permitF', 'no-capability']);

export class PublicationProofError extends Error {
  constructor(code, detail) {
    super(detail ? `publication proof: ${code} (${detail})` : `publication proof: ${code}`);
    this.name = 'PublicationProofError';
    this.code = code;
  }
}
const fail = (code, detail) => { throw new PublicationProofError(code, detail); };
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

async function openEnv(ctx, adapterLoader = loadAdapter) {
  must(ctx && typeof ctx === 'object', 'missing-context');
  must(ctx.diagnostic && typeof ctx.diagnostic.query === 'function', 'missing-diagnostic');
  must(ctx.lease !== undefined && ctx.lease !== null, 'missing-lease');
  must(typeof ctx.owner === 'string' && ctx.owner.length > 0, 'missing-owner');
  must(ctx.manifest && typeof ctx.manifest.nonce === 'string' && ctx.manifest.nonce.length > 0, 'missing-nonce');
  must(typeof ctx.reserveConnections === 'function' && typeof ctx.releaseConnections === 'function', 'missing-budget');
  const adapter = await adapterLoader();
  for (const fn of ['stageSubject', 'childActions', 'readPrimary', 'expectedDelta', 'expirePermit', 'revokePermission', 'connectionOf']) {
    must(typeof adapter[fn] === 'function', 'absent-mapping', `adapter.${fn}`);
  }
  return { ctx, adapter, client: ctx.diagnostic, nonce: ctx.manifest.nonce, owner: ctx.owner };
}

let actionSeq = 0;
const nextActionId = (scenarioId) => { actionSeq += 1; return `${scenarioId}-a${actionSeq}`; };

async function stage(env, label, opts = {}) {
  const staged = await env.adapter.stageSubject({
    client: env.client, manifest: env.ctx.manifest, nonce: env.nonce, label: `${env.owner}:${label}`,
    kind: opts.kind ?? 'ordinary', fact: Boolean(opts.fact), generation: opts.generation ?? 1, variant: opts.variant ?? 'live',
  });
  must(staged && staged.ids && typeof staged.ids.ownerId === 'string' && typeof staged.ids.sceneId === 'string', 'bad-stage');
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

/* --------------------------------------------------------------------------------------- controlled child run */
/**
 * One controlled action in one forked child. `onHit(hit, helpers)` runs at every barrier BEFORE release.
 * Expectations are exact; any missing/wrong/duplicate hit, wrong forward count or non-clean exit throws.
 */
async function runFault(env, staged, scenarioId, spec, expect, onHit = async () => {}) {
  env.ctx.reserveConnections(1);
  const actionId = nextActionId(scenarioId);
  const full = {
    actionId, scenarioId, childId: `${scenarioId}-c${actionSeq}`, action: spec.action, txRole: spec.txRole, point: spec.point,
    occurrence: spec.occurrence, mode: spec.mode, scope: { nonce: env.nonce, ...spec.scope },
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
    const seen = handle.frames.find(pred);
    if (seen !== undefined && !seen.__taken) { seen.__taken = true; resolve(seen); return; }
    const check = (frame) => { if (pred(frame) && !frame.__taken) { frame.__taken = true; resolve(frame); } else waiters.push(check); };
    waiters.push(check);
    handle.waitExit().then((x) => reject(new PublicationProofError('child-exited-early', String(x.code))));
  });
  try {
    handle.child.send({ kind: 'd04-connect', connection: env.adapter.connectionOf(env.client), payload: staged.payload, registration: {
      host: env.owner, purpose: 'publication', subject: staged.ids.subjectId, generation: spec.generation ?? 1, childId: full.childId,
    }, nonce: env.nonce });
    handle.send({ type: 'arm', actionId, spec: full });
    await next((f) => f.type === 'armed' && f.actionId === actionId);
    const wantHits = full.mode === 'pause-before-and-after' ? 2 : full.mode.startsWith('pause') ? 1 : 0;
    for (let i = 0; i < wantHits; i += 1) {
      const hit = await next((f) => f.type === 'hit' && f.actionId === actionId);
      must(hit.point === full.point && hit.occurrence === full.occurrence && hit.txRole === full.txRole, 'wrong-hit', `${hit.point}#${hit.occurrence}`);
      await onHit(hit, { pid: hit.backendPid });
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
    if (expect?.exactHits !== undefined) must(handle.frames.filter((x) => x.type === 'hit').length === expect.exactHits, 'hit-count');
    return { hits: handle.frames.filter((x) => x.type === 'hit'), finished: f };
  } finally {
    env.ctx.releaseConnections(1);
  }
}

const idScope = (ids, keys) => Object.fromEntries(keys.map((k) => [k, ids[k]]));
const SCOPE_BY_POINT = Object.freeze({
  'owner-lock': ['ownerId'], 'adopt-revision': ['libraryId'], 'adopt-root': ['libraryId', 'rootId'], 'adopt-receipt': ['operationId'],
  'adopt-stage': ['operationId'], 'publish-scene': ['operationId'], 'publish-operation': ['id', 'ownerId'], 'publish-head': ['campaignId', 'ownerId'],
  'permit-consume': ['operationId', 'ownerId'], 'publication-prepare': ['operationId'], commit: [], 'final-clock': [], 'permission-epoch': ['ownerId'],
});
function scopeFor(point, ids) {
  const keys = SCOPE_BY_POINT[point];
  must(keys !== undefined, 'absent-scope', point);
  return idScope({ ...ids, id: ids.operationId }, keys);
}
const spec = (action, txRole, point, occurrence, mode, ids, extra = {}) => ({ action, txRole, point, occurrence, mode, scope: scopeFor(point, ids), ...extra });

/* ------------------------------------------------------------------------------------------------ blocker */
async function blockerPidsOf(env, pid) {
  const r = await env.client.query('SELECT pid, pg_blocking_pids(pid) AS blockers FROM pg_stat_activity WHERE wait_event_type = $1 AND $2 = ANY(pg_blocking_pids(pid))', ['Lock', pid]);
  return r.rows;
}
/** Bounded observation of the actual blocked backend (state observation, not time-ordering of the race). */
async function awaitBlocked(env, holderPid, rounds = 200) {
  for (let i = 0; i < rounds; i += 1) {
    const rows = await blockerPidsOf(env, holderPid);
    if (rows.length === 1) return rows[0].pid;
    must(rows.length === 0, 'multiple-blocked');
    await new Promise((r) => setImmediate(r));
  }
  return fail('no-blocker-observed', String(holderPid));
}

/* --------------------------------------------------------------------------------------------- scenarios */
async function B01(ctx) {
  const env = await openEnv(ctx);
  const st = await stage(env, 'b01', { fact: true });
  const pre = await read(env, st.ids);
  const delta = env.adapter.expectedDelta({ fact: true, recovery: false });
  // final-clock is exactly one physical statement in the publish tx: observing it proves actual final SQL fence on the positive path.
  await runFault(env, st, 'B01', spec('publish', 'publish', 'final-clock', 1, 'pause-after', st.ids), { exactHits: 1 }, async () => {
    assertSame(pre, await read(env, st.ids), 'uncommitted-at-final-clock');
  });
  const post = await read(env, st.ids);
  assertDelta(pre, post, delta, 'published');
  must(post.scene === pre.scene + 1 && post.receipt === pre.receipt + 1 && post.selector === pre.selector + 1, 'canon-shape');
  return { id: 'B01', published: true };
}

async function rollbackAt(env, id, label, point, occurrence, txRole, action, opts) {
  const st = await stage(env, label, opts);
  const pre = await read(env, st.ids);
  await runFault(env, st, id, spec(action, txRole, point, occurrence, 'rollback-after', st.ids, { generation: opts.generation }), { exactHits: 0 });
  assertSame(pre, await read(env, st.ids), `rollback ${point}#${occurrence}`);
  return { point, occurrence, txRole, fact: Boolean(opts.fact), generation: opts.generation ?? null };
}

async function overrun(env, id, label, point, count, fact) {
  // The n+1 physical occurrence must NOT exist: the controller then fails the action (matched 0), proving the exact count.
  const st = await stage(env, `${label}-over`, { fact });
  let refused = false;
  try {
    await runFault(env, st, id, spec('publish', 'publish', point, count + 1, 'rollback-after', st.ids), { exactHits: 0 });
  } catch (error) {
    must(error instanceof PublicationProofError && /fault-mismatch|child-not-clean|wrong-point-hit|finished-count|child-exited-early/.test(error.code), 'overrun-wrong-failure', error?.message);
    refused = true;
  }
  must(refused, 'overrun-occurrence-exists', `${point}#${count + 1}`);
}

async function B02(ctx) {
  const env = await openEnv(ctx);
  const done = [];
  for (const fact of [false, true]) {
    for (const point of WRITE_POINTS) {
      requirePoint(point);
      if (fact && point !== 'adopt-revision') continue; // fact changes only the physical adopt-revision count (Gaps)
      const n = occurrencesOf(point, fact);
      for (let o = 1; o <= n; o += 1) done.push(await rollbackAt(env, 'B02', `b02-${point}-${o}-${fact}`, point, o, 'publish', 'publish', { fact }));
      await overrun(env, 'B02', `b02-${point}-${fact}`, point, n, fact);
    }
  }
  requirePoint('permit-consume');
  for (const generation of [1, 2]) for (const fact of [false, true]) {
    done.push(await rollbackAt(env, 'B02', `b02-consume-g${generation}-${fact}`, 'permit-consume', 1, 'recovery-publish', 'recovery-publish', { kind: 'recovery', fact, generation }));
  }
  return { id: 'B02', rollbacks: done.length };
}

async function B03(ctx) {
  const env = await openEnv(ctx);
  requirePoint('commit');
  const out = [];
  for (const [txRole, action, kind] of [['publish', 'publish', 'ordinary'], ['recovery-publish', 'recovery-publish', 'recovery']]) {
    for (const mode of ['commit-before-forward', 'commit-after-forward']) {
      const st = await stage(env, `b03-${txRole}-${mode}`, { kind });
      const pre = await read(env, st.ids);
      await runFault(env, st, 'B03', spec(action, txRole, 'commit', 1, mode, st.ids), { exactHits: 0 });
      const post = await read(env, st.ids); // fresh exact primary observation
      if (mode === 'commit-before-forward') assertSame(pre, post, 'before-forward-rolled-back');
      else {
        assertDelta(pre, post, env.adapter.expectedDelta({ fact: false, recovery: kind === 'recovery', generation: 1 }), 'after-forward-committed');
        must(post.scene === pre.scene + 1, 'one-scene'); // reserved scene id retained: no new IDs
      }
      // exact historical replay (no new ID / permit / frontier): lock-only owner-lock pause, then identical counts
      const settled = await read(env, st.ids);
      await runFault(env, st, 'B03', spec('replay-publish', txRole, 'owner-lock', 1, 'pause-after', st.ids), { exactHits: 1 });
      assertSame(settled, await read(env, st.ids), `replay ${txRole} ${mode}`);
      out.push({ txRole, mode });
    }
  }
  return { id: 'B03', branches: out.length };
}

async function refusedAttempt(env, id, label, action, txRole, opts) {
  const st = await stage(env, label, opts);
  const pre = await read(env, st.ids);
  await runFault(env, st, id, spec(action, txRole, 'owner-lock', 1, 'pause-after', st.ids), { exactHits: 1 }, async () => {
    assertSame(pre, await read(env, st.ids), `refusal-at-lock ${label}`);
  });
  assertSame(pre, await read(env, st.ids), `refused ${label}`); // zero adopt-*/publish-* writes
  return st;
}

async function B04(ctx) {
  const env = await openEnv(ctx);
  for (const field of CROSSED_FIELDS) await refusedAttempt(env, 'B04', `b04-${field}`, 'publish', 'publish', { variant: `crossed:${field}` });
  // exact historical replay creates no new ID/permit/frontier
  const st = await stage(env, 'b04-replay');
  await runFault(env, st, 'B04', spec('publish', 'publish', 'final-clock', 1, 'pause-after', st.ids), { exactHits: 1 });
  const settled = await read(env, st.ids);
  await runFault(env, st, 'B04', spec('replay-publish', 'publish', 'owner-lock', 1, 'pause-after', st.ids), { exactHits: 1 });
  assertSame(settled, await read(env, st.ids), 'historical replay');
  return { id: 'B04', crossed: CROSSED_FIELDS.length };
}

async function B05(ctx) {
  const env = await openEnv(ctx);
  await refusedAttempt(env, 'B05', 'b05-fence-before-complete', 'publish', 'publish', { variant: 'fence-before-complete' });
  await refusedAttempt(env, 'B05', 'b05-fence-after-complete', 'publish', 'publish', { variant: 'fence-after-complete' }); // normal denied after terminal fence
  return { id: 'B05', fenced: 2 };
}

async function B06(ctx) {
  const env = await openEnv(ctx);
  for (const variant of PREP_REFUSALS) await refusedAttempt(env, 'B06', `b06-${variant}`, 'recovery-prepare', 'recovery-prepare', { kind: 'recovery', variant });
  await refusedAttempt(env, 'B06', 'b06-normal-prep-refused', 'ordinary-prepare', 'ordinary-prepare', { kind: 'recovery', variant: 'fence-after-complete' });
  // positive live preparation: Prepared appears on commit only, original permit stays reserved and unconsumed
  {
    const st = await stage(env, 'b06-prep-live', { kind: 'recovery' });
    const pre = await read(env, st.ids);
    await runFault(env, st, 'B06', spec('recovery-prepare', 'recovery-prepare', 'publication-prepare', 1, 'pause-after', st.ids), { exactHits: 1 }, async () => {
      assertSame(pre, await read(env, st.ids), 'prep-uncommitted');
    });
    const post = await read(env, st.ids);
    assertDelta(pre, post, { prepared: 1 }, 'prep-committed');
    must(post.permitConsumed === pre.permitConsumed && post.permitReserved === pre.permitReserved, 'prep-consumed-permit');
  }
  // unknown prep COMMIT both branches; exact primary observation before explicit repeat; never final while unresolved
  for (const mode of ['commit-before-forward', 'commit-after-forward']) {
    const st = await stage(env, `b06-unknown-${mode}`, { kind: 'recovery' });
    const pre = await read(env, st.ids);
    await runFault(env, st, 'B06', spec('recovery-prepare', 'recovery-prepare', 'commit', 1, mode, st.ids), { exactHits: 0 });
    const observed = await read(env, st.ids);
    must(observed.permitConsumed === pre.permitConsumed, 'prep-consumed-permit');
    await refusedAttempt(env, 'B06', `b06-final-unresolved-${mode}`, 'recovery-publish', 'recovery-publish', { kind: 'recovery', variant: 'prep-unknown' });
    if (mode === 'commit-before-forward') {
      assertSame(pre, observed, 'unknown-rolled-back');
      await runFault(env, st, 'B06', spec('recovery-prepare', 'recovery-prepare', 'publication-prepare', 1, 'pause-after', st.ids), { exactHits: 1 });
      assertDelta(pre, await read(env, st.ids), { prepared: 1 }, 'repeat-after-observed-absent');
    } else {
      assertDelta(pre, observed, { prepared: 1 }, 'unknown-committed'); // committed branch: no reallocation, repeat is a pure replay
      const settled = await read(env, st.ids);
      await runFault(env, st, 'B06', spec('recovery-prepare', 'recovery-prepare', 'owner-lock', 1, 'pause-after', st.ids), { exactHits: 1 });
      assertSame(settled, await read(env, st.ids), 'repeat-replay');
    }
  }
  return { id: 'B06', refusals: PREP_REFUSALS.length };
}

// B07 variants: only mapped points. `mount-epoch` is UNMAPPED in faults.mjs; its variant throws typed `unmapped-point`.
async function grantRaceVariant(env, order, point) {
  requirePoint(point); // throws typed unmapped-point for mount-epoch; never substituted
  const st = await stage(env, `b07-${point}-${order}`);
  const pre = await read(env, st.ids);
  env.ctx.reserveConnections(1); // second concurrent child (the first reserves its own inside runFault)
  try {
    let holder = null;
    const pub = order === 'publish-wins' ? 'publish' : 'permission-write';
    const holderSpec = pub === 'publish' ? spec('publish', 'publish', 'owner-lock', 1, 'pause-after', st.ids) : spec('permission-write', 'permission-write', 'owner-lock', 1, 'pause-after', st.ids);
    const racerSpec = pub === 'publish' ? spec('permission-write', 'permission-write', point, 1, 'pause-after', st.ids) : spec('publish', 'publish', 'final-clock', 1, 'pause-after', st.ids);
    let racer;
    await runFault(env, st, 'B07', holderSpec, { exactHits: 1 }, async (hit) => {
      holder = hit.backendPid;
      racer = runFault(env, st, 'B07', racerSpec, {}, async () => {});
      const blocked = await awaitBlocked(env, holder); // diagnostic proves the blocker PID of the loser
      must(blocked !== holder, 'self-block');
    });
    if (racer !== undefined) {
      try { await racer; } catch (error) { must(order === 'revoke-wins' && /fault-mismatch|child-not-clean|wrong-point-hit|child-exited-early|finished-count/.test(error.code), 'racer-unexpected', error.message); }
    }
    const post = await read(env, st.ids);
    if (order === 'publish-wins') assertDelta(pre, post, env.adapter.expectedDelta({ fact: false, recovery: false }), 'publish-won');
    else assertSame(pre, post, 'revoke-won-no-adoption');
  } finally {
    env.ctx.releaseConnections(1);
  }
}

async function B07(ctx) {
  const env = await openEnv(ctx);
  const recorded = [];
  for (const point of ['permission-epoch', 'mount-epoch']) {
    for (const order of ['publish-wins', 'revoke-wins']) {
      try {
        await grantRaceVariant(env, order, point);
        recorded.push({ point, order, status: 'proved' });
      } catch (error) {
        if (error instanceof PublicationProofError && error.code === 'unmapped-point') recorded.push({ point, order, status: 'unmapped-point' });
        else throw error;
      }
    }
  }
  must(recorded.filter((r) => r.status === 'proved').length === 2, 'grant-race-incomplete');
  return { id: 'B07', variants: recorded };
}

async function expireAt(env, id, label, point, occurrence, txRole, action, opts) {
  const st = await stage(env, label, { kind: 'recovery', ...opts });
  const pre = await read(env, st.ids);
  await runFault(env, st, id, spec(action, txRole, point, occurrence, 'pause-after', st.ids), { exactHits: 1 }, async () => {
    await env.adapter.expirePermit(env.client, st.ids); // expiry crosses the actual DB clock while the tx is paused
  });
  const post = await read(env, st.ids);
  assertSame(pre, post, `expired ${label}`); // whole tx rolled back; permit consumption absent; reserved slot stays
  must(post.permitReserved === pre.permitReserved && post.permitConsumed === pre.permitConsumed, 'permit-state');
  return post;
}

async function B08(ctx) {
  const env = await openEnv(ctx);
  requirePoint('final-clock');
  requirePoint('publication-prepare');
  // expiry during the actual owner-lock wait, and after the last final mutation (permit consumption precedes the final clock)
  await expireAt(env, 'B08', 'b08-lock-wait', 'owner-lock', 1, 'recovery-publish', 'recovery-publish');
  await expireAt(env, 'B08', 'b08-after-consume', 'permit-consume', 1, 'recovery-publish', 'recovery-publish');
  // B08-prep: prep write crosses expiry, final clock observed, no Prepared and no consume
  await expireAt(env, 'B08', 'b08-prep-expired', 'publication-prepare', 1, 'recovery-prepare', 'recovery-prepare');
  // B08-prep still live: rollback-after leaves no Prepared, capability retained; explicit prep then final attempt
  {
    const st = await stage(env, 'b08-prep-live', { kind: 'recovery' });
    const pre = await read(env, st.ids);
    await runFault(env, st, 'B08', spec('recovery-prepare', 'recovery-prepare', 'publication-prepare', 1, 'rollback-after', st.ids), { exactHits: 0 });
    assertSame(pre, await read(env, st.ids), 'prep-rollback-live');
    await runFault(env, st, 'B08', spec('recovery-prepare', 'recovery-prepare', 'publication-prepare', 1, 'pause-after', st.ids), { exactHits: 1 });
    const prepared = await read(env, st.ids);
    assertDelta(pre, prepared, { prepared: 1 }, 'explicit-prep');
    await runFault(env, st, 'B08', spec('recovery-publish', 'recovery-publish', 'final-clock', 1, 'pause-after', st.ids), { exactHits: 1 });
    assertDelta(prepared, await read(env, st.ids), { ...env.adapter.expectedDelta({ fact: false, recovery: true, generation: 1 }), prepared: 0 }, 'final-after-prep');
  }
  // final recovery with live permit: final clock must be actually observed (matched 0 fails the child, hence the scenario)
  {
    const st = await stage(env, 'b08-final-live', { kind: 'recovery' });
    const pre = await read(env, st.ids);
    await runFault(env, st, 'B08', spec('recovery-publish', 'recovery-publish', 'final-clock', 1, 'pause-after', st.ids), { exactHits: 1 });
    const post = await read(env, st.ids);
    must(post.permitConsumed === pre.permitConsumed + 1, 'consumed-once');
  }
  return { id: 'B08', variants: 5 };
}

const def = (id, owner, points, run) => Object.freeze({ id, owner, points: Object.freeze(points), run });
export const scenarios = Object.freeze([
  def('B01', 'pub-b01', ['final-clock', ...WRITE_POINTS, 'publication-prepare'], B01),
  def('B02', 'pub-b02', [...WRITE_POINTS, 'permit-consume'], B02),
  def('B03', 'pub-b03', ['commit', 'owner-lock'], B03),
  def('B04', 'pub-b04', ['owner-lock', 'final-clock'], B04),
  def('B05', 'pub-b05', ['owner-lock'], B05),
  def('B06', 'pub-b06', ['owner-lock', 'publication-prepare', 'commit'], B06),
  def('B07', 'pub-b07', ['owner-lock', 'permission-epoch', 'final-clock', 'mount-epoch'], B07),
  def('B08', 'pub-b08', ['owner-lock', 'publication-prepare', 'permit-consume', 'final-clock'], B08),
]);
export const __testing = Object.freeze({ openEnv, requirePoint, grantRaceVariant, OCCURRENCES });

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
