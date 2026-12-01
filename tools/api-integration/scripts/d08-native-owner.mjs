/**
 * D08 E1 native harness owner (12 T01, NATIVE-PLANNING.md P2a/P2b).
 *
 * Source-only module: importing it has no effect and nothing here runs a
 * native command by itself. Every cluster, process, filesystem-lock and
 * transport access goes through injected `io`; the `default*` factories only
 * construct real adapters for the separately authorized native runner.
 * Receipts, results and cookies stay in memory; only static reason codes
 * leave this module.
 */
import { Buffer } from 'node:buffer';
import { createHash, randomUUID } from 'node:crypto';
import { clearTimeout, setTimeout } from 'node:timers';
import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import process from 'node:process';
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { dirname, isAbsolute, join } from 'node:path';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA40 = /^[0-9a-f]{40}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const SLOT = /^dev-[1-9][0-9]*$/;
const OPAQUE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const KUBE_CONTEXT = 'kind-offscreen-dev';
const PG_CONTEXT = 'kind-offscreen-dev';
const PG_NAMESPACE = 'offscreen-dev-postgres';
const PG_CLUSTER = 'dev-pg';
const PG_POD = 'dev-pg-1';

export const PLAN_MAX_BYTES = 4096;
export const SOURCE_MAX_BYTES = 256 * 1024;
export const REQUEST_MAX_BYTES = 16 * 1024;
export const FRAME_MAX_BYTES = 400 * 1024;
export const STDOUT_MAX_BYTES = 64 * 1024;
export const OVERALL_DEADLINE_MS = 30_000;
export const OPENED_TO_PROCEED_MS = 15_000;
export const FAULT_LOCK_WATCHDOG_MS = 10_000;
export const MAX_FAULT_COMMANDS = 5;
export const HEADROOM_PRE = 3;
export const HEADROOM_OPENED = 2;
const HTTP_TEXT_MAX_BYTES = 4096;
const HTTP_RESULT_KEYS = Object.freeze([
  'status',
  'marker',
  'tag',
  'contentType',
  'setCookieCount',
  'hasLocation',
  'hasETag',
  'hasLastModified',
  'redirected',
  'bytes',
  'text',
]);
export const OPS = Object.freeze([
  'preflight',
  'seed',
  'verify',
  'expire',
  'revoke',
  'cleanup',
  'fault',
  'http',
]);
const MUTATING = new Set(['seed', 'expire', 'revoke', 'cleanup', 'fault']);
const D08_ENV_NAMES = Object.freeze([
  'OFFSCREEN_D08_API_FIXTURE',
  'OFFSCREEN_D08_WEB_FIXTURE',
  'OFFSCREEN_D08_API_NAMESPACE',
  'OFFSCREEN_D08_API_GAME_PORT',
  'OFFSCREEN_DEV_D08_LAUNCH_ID',
]);
const D08_ANNOTATION = 'offscreen.dev/d08-launch';
const REVISION = 'deployment.kubernetes.io/revision';

/** Fixed physical roots of the remote bootstrap (`/app` is read-only). */
export const NATIVE_TMP_PREFIX = '/tmp/offscreen-d08-';
export const NATIVE_MODULES_ROOT = '/app/tools/api-integration/node_modules';

/**
 * Builds the bootstrap sent after `node --input-type=module -e`. The roots are
 * fixed in the shipped constant; the parameters exist only as a test seam and
 * never come from a plan, request or caller.
 *
 * @param {{tmpPrefix?: string, modulesRoot?: string}} [roots]
 */
export function buildNativeBootstrap(roots = {}) {
  const tmpPrefix = JSON.stringify(roots.tmpPrefix ?? NATIVE_TMP_PREFIX);
  const modulesRoot = JSON.stringify(roots.modulesRoot ?? NATIVE_MODULES_ROOT);
  return `import{createHash}from'node:crypto';import{mkdtempSync,writeFileSync,readFileSync,rmSync,lstatSync,symlinkSync,unlinkSync}from'node:fs';import{join}from'node:path';import{pathToFileURL}from'node:url';
const MAX=${FRAME_MAX_BYTES};const lines=[];const waiters=[];let buf='';let total=0;let ended=false;
const flush=()=>{while(waiters.length&&(lines.length||ended))waiters.shift()(lines.length?lines.shift():null);};
process.stdin.setEncoding('utf8');
process.stdin.on('data',c=>{total+=c.length;if(total>MAX+${STDOUT_MAX_BYTES}){process.exit(2);}buf+=c;let i;while((i=buf.indexOf('\\n'))>=0){lines.push(buf.slice(0,i));buf=buf.slice(i+1);}flush();});
process.stdin.on('end',()=>{ended=true;flush();});
const read=()=>new Promise(r=>{waiters.push(r);flush();});
const write=f=>{process.stdout.write(JSON.stringify(f)+'\\n');};
const sha=b=>createHash('sha256').update(b).digest('hex');
let dir=null;
try{
const first=await read();
if(first===null||first.length>MAX)process.exit(2);
const f=JSON.parse(first);
const src=Buffer.from(String(f.sourceB64),'base64');
if(src.length>${SOURCE_MAX_BYTES}||sha(src)!==f.sha256)process.exit(2);
const mods=lstatSync(${modulesRoot});
if(!mods.isDirectory()||mods.isSymbolicLink())process.exit(2);
dir=mkdtempSync(${tmpPrefix});
const dst=lstatSync(dir);
if(!dst.isDirectory()||dst.isSymbolicLink()||(dst.mode&0o777)!==0o700)throw new Error('dir');
const link=join(dir,'node_modules');
symlinkSync(${modulesRoot},link);
const file=join(dir,'fixture.mjs');
writeFileSync(file,src,{mode:0o600,flag:'wx'});
if(sha(readFileSync(file))!==f.sha256)throw new Error('digest');
const mod=await import(pathToFileURL(file).href);
await mod.runFixtureCommand(f.request,{read,write});
}catch{process.exitCode=2;}finally{if(dir){try{unlinkSync(join(dir,'node_modules'));}catch{}rmSync(dir,{recursive:true,force:true});}}
`;
}

/** Fixed remote bootstrap; sole thing sent after `node --input-type=module -e`. */
export const NATIVE_BOOTSTRAP = buildNativeBootstrap();

class Refusal extends Error {
  /** @param {string} reason */
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}
/** @param {string} reason @returns {never} */
const refuse = (reason) => {
  throw new Refusal(reason);
};
/** @param {any} v */
const clone = (v) => JSON.parse(JSON.stringify(v));
/** @param {unknown} v */
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {unknown} v */
const isCount = (v) =>
  Number.isSafeInteger(v) && /** @type {number} */ (v) >= 0;
/** @param {Record<string, any>} o @param {readonly string[]} keys */
const exactKeys = (o, keys) => {
  const k = Object.keys(o);
  return k.length === keys.length && keys.every((x) => k.includes(x));
};
/** @param {unknown} a @param {unknown} b */
function deepEqual(a, b) {
  if (a === b) return true;
  if (!isObj(a) && !Array.isArray(a)) return false;
  if (!isObj(b) && !Array.isArray(b)) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(/** @type {object} */ (a));
  const kb = Object.keys(/** @type {object} */ (b));
  return (
    ka.length === kb.length &&
    ka.every(
      (k) =>
        Object.hasOwn(/** @type {object} */ (b), k) &&
        deepEqual(/** @type {any} */ (a)[k], /** @type {any} */ (b)[k]),
    )
  );
}
/**
 * Runs `fn`, converting any thrown Refusal into a static `{ok:false}`.
 * @param {() => any} fn
 */
function guarded(fn) {
  try {
    return fn();
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Refusal ? error.reason : 'owner-fault',
    };
  }
}

/* -------------------------------------------------------------- deadline -- */

/** Real monotonic clock; composition and tests inject the same function. */
const monotonicNow = () => performance.now();

/**
 * One immutable absolute monotonic deadline (C4). Direct source callers get
 * one created at entry when omitted; a supplied value must be finite and no
 * later than now + OVERALL_DEADLINE_MS.
 * @param {any} deadlineAt @param {() => number} now
 */
function resolveDeadline(deadlineAt, now) {
  const limit = now() + OVERALL_DEADLINE_MS;
  if (deadlineAt === undefined) return limit;
  if (!Number.isFinite(deadlineAt) || deadlineAt > limit)
    refuse('deadline-invalid');
  return deadlineAt;
}

/** Refuses when the absolute deadline is exhausted (no dispatch/late effect). */
function checkDeadline(deadlineAt, now) {
  if (!(deadlineAt - now() > 0)) refuse('deadline');
}

/**
 * `floor(min(localCap, deadlineAt - now))` computed immediately before a
 * dispatch; <= 0 refuses with no dispatch and no late `Math.max(1, ...)`.
 */
function budgetMs(deadlineAt, now, cap) {
  const ms = Math.floor(Math.min(cap, deadlineAt - now()));
  if (!(ms > 0)) refuse('deadline');
  return ms;
}

/* ------------------------------------------------------------------ plan -- */

const PLAN_KEYS = Object.freeze([
  'version',
  'runId',
  'sourceSha',
  'slotId',
  'namespaceUid',
  'checkoutPath',
  'approvalRef',
]);

/**
 * Strict flat-JSON tokenizer: one object of scalar string/integer members.
 * Returns the ordered member list (duplicates preserved after unescaping) so
 * the caller can refuse semantic duplicates; anything else refuses.
 * @param {string} text
 * @returns {Array<[string, string|number]>}
 */
function tokenizeFlatJson(text) {
  let i = 0;
  const ws = () => {
    while (
      text[i] === ' ' ||
      text[i] === '\t' ||
      text[i] === '\n' ||
      text[i] === '\r'
    )
      i++;
  };
  const str = () => {
    if (text[i] !== '"') refuse('plan-malformed');
    i++;
    let out = '';
    for (;;) {
      if (i >= text.length) refuse('plan-malformed');
      const c = text[i++];
      if (c === '"') return out;
      if (c.charCodeAt(0) < 0x20) refuse('plan-malformed');
      if (c !== '\\') {
        out += c;
        continue;
      }
      const e = text[i++];
      const simple = {
        '"': '"',
        '\\': '\\',
        '/': '/',
        b: '\b',
        f: '\f',
        n: '\n',
        r: '\r',
        t: '\t',
      };
      if (e !== undefined && Object.hasOwn(simple, e)) out += simple[e];
      else if (e === 'u') {
        const h = text.slice(i, i + 4);
        if (!/^[0-9a-fA-F]{4}$/.test(h)) refuse('plan-malformed');
        out += String.fromCharCode(parseInt(h, 16));
        i += 4;
      } else refuse('plan-malformed');
    }
  };
  /** @type {Array<[string, string|number]>} */
  const members = [];
  ws();
  if (text[i++] !== '{') refuse('plan-malformed');
  ws();
  if (text[i] === '}') {
    i++;
  } else {
    for (;;) {
      ws();
      const key = str();
      ws();
      if (text[i++] !== ':') refuse('plan-malformed');
      ws();
      let value;
      if (text[i] === '"') value = str();
      else {
        const m = /^(0|[1-9][0-9]{0,8})(?![0-9.eE+\-A-Za-z])/.exec(
          text.slice(i, i + 12),
        );
        if (!m) refuse('plan-malformed');
        value = Number(m[1]);
        i += m[1].length;
      }
      members.push([key, value]);
      ws();
      const d = text[i++];
      if (d === '}') break;
      if (d !== ',') refuse('plan-malformed');
    }
  }
  ws();
  if (i !== text.length) refuse('plan-malformed');
  return members;
}

/**
 * Reads at most `max` bytes (and refuses one more) from one open descriptor
 * after fstat proves a private regular file owned by `uid`.
 * @param {number} fd @param {number} max @param {number} uid
 * @param {string} prefix
 */
function readPrivateDescriptor(fd, max, uid, prefix) {
  const st = fstatSync(fd);
  if (!st.isFile()) refuse(`${prefix}-not-regular`);
  if (st.size > max) refuse(`${prefix}-too-large`);
  if ((st.mode & 0o077) !== 0) refuse(`${prefix}-not-private`);
  if (st.uid !== uid) refuse(`${prefix}-owner`);
  const buf = Buffer.alloc(max + 1);
  let n = 0;
  for (;;) {
    const r = readSync(fd, buf, n, max + 1 - n, null);
    if (r === 0) break;
    n += r;
    if (n > max) refuse(`${prefix}-too-large`);
  }
  return buf.subarray(0, n);
}

/** @param {{uid?: number|null}} io */
function effectiveUid(io) {
  const uid =
    io.uid !== undefined && io.uid !== null
      ? io.uid
      : typeof process.getuid === 'function'
        ? process.getuid()
        : null;
  return Number.isSafeInteger(uid) ? /** @type {number} */ (uid) : null;
}

/**
 * Opens a private regular file without following a final symlink.
 * @param {string} path @param {string} prefix
 */
function openPrivateNoFollow(path, prefix) {
  try {
    return openSync(path, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  } catch (error) {
    const code = /** @type {any} */ (error)?.code;
    if (code === 'ENOENT') return refuse(`${prefix}-missing`);
    if (code === 'ELOOP' || code === 'EMLINK')
      return refuse(`${prefix}-not-regular`);
    return refuse(`${prefix}-unreadable`);
  }
}

/**
 * Closed owner-private plan file. Scope, not a grant.
 *
 * @param {string} path
 * @param {{uid?: number|null}} [io]
 */
export function readNativePlan(path, io = {}) {
  return guarded(() => {
    if (typeof path !== 'string' || !isAbsolute(path)) refuse('plan-path');
    const uid = effectiveUid(io);
    if (uid === null) refuse('plan-owner');
    const fd = openPrivateNoFollow(path, 'plan');
    let bytes;
    try {
      bytes = readPrivateDescriptor(fd, PLAN_MAX_BYTES, uid, 'plan');
    } finally {
      closeSync(fd);
    }
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
        bytes,
      );
    } catch {
      return refuse('plan-malformed');
    }
    const members = tokenizeFlatJson(text);
    const seen = new Set();
    for (const [k] of members) {
      if (seen.has(k)) refuse('plan-duplicate-key');
      seen.add(k);
    }
    if (
      members.length !== PLAN_KEYS.length ||
      !PLAN_KEYS.every((k) => seen.has(k))
    )
      refuse('plan-keys');
    const value = Object.fromEntries(members);
    if (
      value.version !== 1 ||
      typeof value.runId !== 'string' ||
      !UUID.test(value.runId) ||
      typeof value.sourceSha !== 'string' ||
      !SHA40.test(value.sourceSha) ||
      typeof value.slotId !== 'string' ||
      !SLOT.test(value.slotId) ||
      typeof value.namespaceUid !== 'string' ||
      !UUID.test(value.namespaceUid) ||
      typeof value.checkoutPath !== 'string' ||
      !isAbsolute(value.checkoutPath) ||
      value.checkoutPath.length > 1024 ||
      value.checkoutPath !== join(value.checkoutPath) ||
      typeof value.approvalRef !== 'string' ||
      value.approvalRef === '' ||
      value.approvalRef.length > 256 ||
      [...value.approvalRef].some((c) => c.charCodeAt(0) < 32)
    )
      refuse('plan-invalid');
    return { ok: true, plan: Object.freeze({ ...value }) };
  });
}

/* ----------------------------------------------------------- inventory -- */

/** @param {Record<string, any>} inv @param {string} kind */
const ofKind = (inv, kind) => inv.items.filter((i) => i?.kind === kind);
/** @param {any} o */
const labels = (o) => o?.metadata?.labels ?? {};
/** @param {any} o */
const owners = (o) => o?.metadata?.ownerReferences ?? [];
/** @param {any} o */
const annotationsOf = (o) => o?.metadata?.annotations ?? {};
/** @param {any} o */
const containersOf = (tpl) => tpl?.spec?.containers ?? [];

/**
 * True when a pod-template carries any reserved D08 name.
 * @param {any} tpl
 */
function templateHasD08(tpl) {
  if (D08_ANNOTATION in (tpl?.metadata?.annotations ?? {})) return true;
  for (const c of [
    ...containersOf(tpl),
    ...(Array.isArray(tpl?.spec?.initContainers)
      ? tpl.spec.initContainers
      : []),
  ]) {
    if ((c?.env ?? []).some((e) => D08_ENV_NAMES.includes(e?.name)))
      return true;
  }
  return false;
}
/** @param {any} tpl @param {string} launchId */
function templateMatchesLaunch(tpl, launchId) {
  // The launch id lives only in the annotation; exact reserved env values are
  // judged by the S4a observer, and no launch env exists in rendered Pods.
  return (
    annotationsOf({ metadata: tpl?.metadata })[D08_ANNOTATION] === launchId
  );
}
/** @param {any} o @param {string} app @param {string} slotId */
const ownedBy = (o, app, slotId) =>
  labels(o).app === app &&
  labels(o)['offscreen.dev/slot'] === slotId &&
  labels(o)['offscreen.dev/owner'] === 'offscreen-dev' &&
  labels(o)['offscreen.rpg/profile'] === 'dev-slot';
/** @param {any} sel @param {string} app @param {string} slotId */
const exactSelector = (sel, app, slotId) =>
  isObj(sel) &&
  Object.keys(sel).length === 2 &&
  sel.app === app &&
  sel['offscreen.dev/slot'] === slotId;
/** @param {any} s @param {string[]} names */
const zeroed = (s, names) =>
  names.every((n) => s?.[n] === undefined || s[n] === 0);

/**
 * Pure exact-graph derivation for one role (`game-api` or `game-web`).
 * Throws Refusal on any missing/duplicate/foreign/stale observation.
 *
 * @param {Record<string, any>} inv `{kind:'present',namespace,items}`
 * @param {{app:string, container:string, slotId:string, namespace:string,
 *   mode:string, launchId:string|null}} spec
 */
function deriveRoleGraph(inv, spec) {
  const { app, container, slotId, namespace, mode, launchId } = spec;
  const deployments = ofKind(inv, 'Deployment').filter(
    (d) => d.metadata?.name === app,
  );
  const services = ofKind(inv, 'Service').filter(
    (s) => s.metadata?.name === app,
  );
  if (deployments.length !== 1 || services.length !== 1)
    refuse('role-missing-or-ambiguous');
  const dep = deployments[0];
  const svc = services[0];
  if (
    !UUID.test(String(dep.metadata.uid)) ||
    dep.metadata.deletionTimestamp !== undefined ||
    !ownedBy(dep, app, slotId) ||
    !exactSelector(dep.spec?.selector?.matchLabels, app, slotId)
  )
    refuse('role-foreign');
  const gen = dep.metadata.generation;
  const ds = dep.status ?? {};
  if (!Number.isSafeInteger(gen) || !(ds.observedGeneration >= gen))
    refuse('role-generation-stale');
  if (dep.spec.replicas !== 1) refuse('role-desired-not-one');
  for (const n of [
    'replicas',
    'updatedReplicas',
    'readyReplicas',
    'availableReplicas',
  ])
    if (ds[n] !== 1) refuse('role-not-converged');
  if (!zeroed(ds, ['unavailableReplicas', 'terminatingReplicas']))
    refuse('role-not-converged');
  const dtpl = dep.spec.template;
  const cs = containersOf(dtpl);
  if (cs.length !== 1 || cs[0].name !== container)
    refuse('container-not-canonical');
  const image = cs[0].image;
  if (typeof image !== 'string' || image === '') refuse('image-missing');
  if (
    svc.metadata.deletionTimestamp !== undefined ||
    !UUID.test(String(svc.metadata.uid)) ||
    !ownedBy(svc, app, slotId) ||
    !exactSelector(svc.spec?.selector, app, slotId)
  )
    refuse('service-foreign');

  const tplOk = (tpl) =>
    mode === 'selected-enabled'
      ? templateMatchesLaunch(tpl, /** @type {string} */ (launchId))
      : mode === 'ordinary-disabled'
        ? !templateHasD08(tpl)
        : true;
  if (!tplOk(dtpl)) refuse('mode-template-mismatch');

  const rss = ofKind(inv, 'ReplicaSet').filter(
    (r) =>
      labels(r).app === app ||
      owners(r).some((x) => x?.kind === 'Deployment' && x.name === app),
  );
  const revision = annotationsOf(dep)[REVISION];
  if (typeof revision !== 'string' || revision === '')
    refuse('revision-missing');
  const current = [];
  for (const rs of rss) {
    const ctl = owners(rs).filter((x) => x?.controller === true);
    if (
      ctl.length !== 1 ||
      ctl[0].kind !== 'Deployment' ||
      ctl[0].name !== app ||
      ctl[0].uid !== dep.metadata.uid ||
      !ownedBy(rs, app, slotId) ||
      rs.metadata.deletionTimestamp !== undefined ||
      !UUID.test(String(rs.metadata.uid))
    )
      refuse('replicaset-foreign');
    const rg = rs.metadata.generation;
    const st = rs.status ?? {};
    if (!(st.observedGeneration >= (rg ?? 0))) refuse('replicaset-stale');
    if (annotationsOf(rs)[REVISION] === revision) {
      current.push(rs);
      if (rs.spec?.replicas !== 1) refuse('replicaset-not-one');
      for (const n of ['replicas', 'readyReplicas', 'availableReplicas'])
        if (st[n] !== 1) refuse('replicaset-not-converged');
      if (!zeroed(st, ['terminatingReplicas']))
        refuse('replicaset-terminating');
      if (!tplOk(rs.spec?.template)) refuse('mode-template-mismatch');
    } else {
      if (rs.spec?.replicas !== 0) refuse('replicaset-old-nonzero');
      if (
        !zeroed(st, [
          'replicas',
          'readyReplicas',
          'availableReplicas',
          'fullyLabeledReplicas',
          'terminatingReplicas',
        ])
      )
        refuse('replicaset-old-nonzero');
    }
  }
  if (current.length !== 1) refuse('replicaset-current-ambiguous');
  const rsCur = current[0];

  const pods = ofKind(inv, 'Pod').filter(
    (p) =>
      labels(p).app === app ||
      owners(p).some(
        (x) =>
          rss.some(
            (r) => r.metadata.uid === x?.uid || r.metadata.name === x?.name,
          ) ||
          (x?.kind === 'Deployment' && x.name === app),
      ),
  );
  if (pods.length !== 1) refuse('pod-count');
  const pod = pods[0];
  const pc = owners(pod).filter((x) => x?.controller === true);
  if (
    pod.metadata.deletionTimestamp !== undefined ||
    !UUID.test(String(pod.metadata.uid)) ||
    pc.length !== 1 ||
    pc[0].kind !== 'ReplicaSet' ||
    pc[0].name !== rsCur.metadata.name ||
    pc[0].uid !== rsCur.metadata.uid ||
    !ownedBy(pod, app, slotId)
  )
    refuse('pod-foreign');
  if (
    mode === 'selected-enabled'
      ? annotationsOf(pod)[D08_ANNOTATION] !== launchId
      : mode === 'ordinary-disabled' &&
        templateHasD08({ metadata: pod.metadata, spec: pod.spec })
  )
    refuse('mode-template-mismatch');
  const conds = pod.status?.conditions;
  if (
    pod.status?.phase !== 'Running' ||
    !Array.isArray(conds) ||
    !conds.some((c) => c?.type === 'Ready' && c.status === 'True')
  )
    refuse('pod-not-ready');
  const statuses = pod.status.containerStatuses;
  if (
    !Array.isArray(statuses) ||
    statuses.length !== 1 ||
    statuses[0].name !== container ||
    statuses[0].ready !== true ||
    !isObj(statuses[0].state?.running) ||
    typeof statuses[0].imageID !== 'string' ||
    statuses[0].imageID === '' ||
    typeof statuses[0].containerID !== 'string' ||
    statuses[0].containerID === '' ||
    !isCount(statuses[0].restartCount)
  )
    refuse('pod-container-mismatch');
  if (
    pod.spec?.containers?.length !== 1 ||
    pod.spec.containers[0].image !== image
  )
    refuse('pod-container-mismatch');

  const slices = ofKind(inv, 'EndpointSlice').filter(
    (e) =>
      labels(e)['kubernetes.io/service-name'] === app ||
      owners(e).some((x) => x?.kind === 'Service' && x.name === app),
  );
  if (slices.length === 0) refuse('endpoint-missing');
  let endpoints = 0;
  for (const slice of slices) {
    const so = owners(slice).filter((x) => x?.kind === 'Service');
    if (
      labels(slice)['kubernetes.io/service-name'] !== app ||
      so.length !== 1 ||
      so[0].name !== app ||
      so[0].uid !== svc.metadata.uid ||
      slice.metadata.deletionTimestamp !== undefined ||
      !Array.isArray(slice.endpoints)
    )
      refuse('endpoint-foreign');
    for (const ep of slice.endpoints) {
      endpoints += 1;
      const c = ep?.conditions;
      const ref = ep?.targetRef;
      if (
        !isObj(c) ||
        c.ready !== true ||
        c.serving === false ||
        c.terminating === true ||
        !isObj(ref) ||
        ref.kind !== 'Pod' ||
        ref.namespace !== namespace ||
        ref.name !== pod.metadata.name ||
        ref.uid !== pod.metadata.uid
      )
        refuse('endpoint-mismatch');
    }
  }
  if (endpoints !== 1) refuse('endpoint-count');
  return {
    deploymentUid: dep.metadata.uid,
    deploymentGeneration: gen,
    rsUid: rsCur.metadata.uid,
    rsGeneration: rsCur.metadata.generation ?? 0,
    serviceUid: svc.metadata.uid,
    podName: pod.metadata.name,
    podUid: pod.metadata.uid,
    containerName: container,
    containerId: statuses[0].containerID,
    imageId: statuses[0].imageID,
    restartCount: statuses[0].restartCount,
    image,
  };
}

const TARGET_KEYS = Object.freeze([
  'namespace',
  'namespaceUid',
  'deploymentUid',
  'deploymentGeneration',
  'rsUid',
  'rsGeneration',
  'serviceUid',
  'podName',
  'podUid',
  'containerName',
  'containerId',
  'imageId',
  'restartCount',
  'runtimeGeneration',
  'mode',
  'launchId',
  'tiltPid',
  'tiltStartTicks',
  'forwardPid',
  'forwardStartTicks',
]);
/** @param {any} a @param {any} b */
export function sameNativeTarget(a, b) {
  return (
    isObj(a) &&
    isObj(b) &&
    exactKeys(a, TARGET_KEYS) &&
    exactKeys(b, TARGET_KEYS) &&
    TARGET_KEYS.every((k) => a[k] === b[k])
  );
}

/**
 * Selects the sole exact API execution target. All cluster access via `io`:
 * `readInventory(owner)`, `classify(owner,inv,expected)`, `run(file,args,opts)`,
 * `parseRuntime`, `runtimeReadiness`, `resolveImageIds(image)`,
 * `observeProcesses()` -> `{tilt:{state,pid,processStartTicks},forward:{...}}`.
 *
 * @param {Record<string, any>} scope `{owner,session,mode,namespaceUid,plan}`
 * @param {Record<string, any>} io
 */
export function selectNativeApiTarget(scope, io, deadlineAt) {
  return guarded(() => {
    const now = io.now ?? monotonicNow;
    const dl = resolveDeadline(deadlineAt, now);
    checkDeadline(dl, now);
    /** Runs one callback with the same bound; late return never authorizes. */
    const call = (fn) => {
      checkDeadline(dl, now);
      const r = fn();
      checkDeadline(dl, now);
      return r;
    };
    const { owner, session, mode, namespaceUid } = scope;
    if (mode !== 'ordinary-disabled' && mode !== 'selected-enabled')
      refuse('mode-invalid');
    const launchId =
      mode === 'selected-enabled'
        ? (session?.d08Fixture?.launchId ?? null)
        : null;
    if (mode === 'selected-enabled' && !UUID.test(String(launchId)))
      refuse('launch-missing');

    if (!UUID.test(String(namespaceUid))) refuse('namespace-uid-mismatch');
    const roleApps = ['game-api', 'game-web'];
    const KINDS = [
      'Deployment',
      'ReplicaSet',
      'Pod',
      'Service',
      'EndpointSlice',
    ];
    const readOnce = () => {
      const inv = call(() => io.readInventory(owner, dl));
      if (!isObj(inv) || inv.kind !== 'present' || !Array.isArray(inv.items))
        refuse('inventory-unavailable');
      if (
        inv.namespace?.metadata?.uid !== namespaceUid ||
        inv.namespace?.metadata?.name !== owner.namespace ||
        inv.namespace?.metadata?.deletionTimestamp !== undefined
      )
        refuse('namespace-uid-mismatch');
      for (const i of inv.items)
        if (!isObj(i) || !KINDS.includes(i.kind)) refuse('inventory-kind');
      // Foreign D08 marker or optional-role resource anywhere refuses.
      for (const d of ofKind(inv, 'Deployment')) {
        const n = d.metadata?.name;
        if (n === 'agent-worker' || n === 'api-foundation')
          refuse('optional-resource-live');
        if (!roleApps.includes(n) && templateHasD08(d.spec?.template))
          refuse('foreign-marker');
      }
      for (const i of inv.items) {
        const app = labels(i).app;
        if (
          app === 'agent-worker' ||
          app === 'api-foundation' ||
          i.metadata?.name === 'agent-worker' ||
          i.metadata?.name === 'api-foundation'
        )
          refuse('optional-resource-live');
        if (
          (i.kind === 'Pod' || i.kind === 'ReplicaSet') &&
          !roleApps.includes(app) &&
          templateHasD08(i.kind === 'Pod' ? i : i.spec?.template)
        )
          refuse('foreign-marker');
      }
      const base = {
        slotId: owner.slotId,
        namespace: owner.namespace,
        mode,
        launchId,
      };
      const api = deriveRoleGraph(inv, {
        ...base,
        app: 'game-api',
        container: 'api',
      });
      const web = deriveRoleGraph(inv, {
        ...base,
        app: 'game-web',
        container: 'web',
      });
      if (mode === 'selected-enabled') {
        const roles = session.d08Fixture.roles;
        if (
          roles.api.uid !== api.deploymentUid ||
          roles.web.uid !== web.deploymentUid ||
          !(roles.api.generation <= api.deploymentGeneration) ||
          !(roles.web.generation <= web.deploymentGeneration)
        )
          refuse('role-record-mismatch');
      }
      return { api, web };
    };

    const firstBoth = readOnce();
    const first = firstBoth.api;
    const accepted = call(() => io.resolveImageIds(first.image, dl));
    const digest = /(?:^|@)(sha256:[a-f0-9]{64})$/.exec(first.imageId)?.[1];
    if (
      digest === undefined ||
      !Array.isArray(accepted) ||
      !accepted.some((id) => id === digest)
    )
      refuse('image-digest-mismatch');
    if (mode === 'selected-enabled') {
      const ready = call(() => io.observeReady(scope, dl));
      const pods = ready?.pods;
      if (
        !isObj(ready) ||
        ready.ok !== true ||
        ready.roles?.api?.uid !== first.deploymentUid ||
        ready.roles?.api?.generation !== first.deploymentGeneration ||
        ready.roles?.web?.uid !== firstBoth.web.deploymentUid ||
        ready.roles?.web?.generation !== firstBoth.web.deploymentGeneration ||
        (pods !== undefined &&
          (pods?.api?.name !== first.podName ||
            pods.api.uid !== first.podUid ||
            pods.web?.name !== firstBoth.web.podName ||
            pods.web.uid !== firstBoth.web.podUid))
      )
        refuse('selected-ready-refused');
    }
    const procs = call(() => io.observeProcesses(scope, dl));
    if (
      !isObj(procs) ||
      procs.tilt?.state !== 'owned' ||
      procs.forward?.state !== 'owned'
    )
      refuse('process-not-owned');

    const slot = owner.slotId;
    const exec = call(() =>
      io.run(
        'kubectl',
        [
          '--context',
          KUBE_CONTEXT,
          '-n',
          owner.namespace,
          'exec',
          first.podName,
          '-c',
          'api',
          '--',
          'node',
          '/app/tools/dev-environments/runtime/status.mjs',
          '--receipt-role',
          'api',
          '--compiled-entry',
          '/app/apps/api/dist/src/main.js',
          '--receipt-dir',
          '/tmp/offscreen-dev-runtime',
          '--environment-id',
          slot,
        ],
        {
          timeoutMs: budgetMs(dl, now, 10_000),
          maxBuffer: 1024 * 1024,
          deadlineAt: dl,
        },
      ),
    );
    const observation = io.parseRuntime(exec);
    const readiness = io.runtimeReadiness(observation, slot);
    if (
      !isObj(readiness) ||
      readiness.ready !== true ||
      readiness.currentGeneration === null ||
      readiness.currentGeneration === undefined
    )
      refuse('runtime-not-ready');

    const second = readOnce();
    if (!deepEqual(firstBoth, second)) refuse('target-drift');
    const after = call(() => io.observeProcesses(scope, dl));
    if (
      !deepEqual(
        [
          procs.tilt.pid,
          procs.tilt.processStartTicks,
          procs.forward.pid,
          procs.forward.processStartTicks,
        ],
        [
          after?.tilt?.pid,
          after?.tilt?.processStartTicks,
          after?.forward?.pid,
          after?.forward?.processStartTicks,
        ],
      ) ||
      after.tilt.state !== 'owned' ||
      after.forward.state !== 'owned'
    )
      refuse('process-drift');
    return {
      ok: true,
      target: Object.freeze({
        namespace: owner.namespace,
        namespaceUid,
        deploymentUid: first.deploymentUid,
        deploymentGeneration: first.deploymentGeneration,
        rsUid: first.rsUid,
        rsGeneration: first.rsGeneration,
        serviceUid: first.serviceUid,
        podName: first.podName,
        podUid: first.podUid,
        containerName: 'api',
        containerId: first.containerId,
        imageId: first.imageId,
        restartCount: first.restartCount,
        runtimeGeneration: readiness.currentGeneration,
        mode,
        launchId,
        tiltPid: procs.tilt.pid,
        tiltStartTicks: procs.tilt.processStartTicks,
        forwardPid: procs.forward.pid,
        forwardStartTicks: procs.forward.processStartTicks,
      }),
    };
  });
}

/**
 * Observes the exact current native scope (caller holds the slot lock).
 * `io`: `git()`->{sha,clean,checkout}, `registryRoot`, `readRegistry(root)`,
 * `lookupEnvironment`, `readSession(root,slot)`->readEnvironmentSessionState
 * shape, `observeOwnership({owner,session})`, `deriveTenant(slot)`, plus the
 * selectNativeApiTarget adapters.
 *
 * @param {Record<string, any>} plan
 * @param {Record<string, any>} io
 */
export function observeNativeScope(plan, io, deadlineAt) {
  return guarded(() => {
    const now = io.now ?? monotonicNow;
    const dl = resolveDeadline(deadlineAt, now);
    const call = (fn) => {
      checkDeadline(dl, now);
      const r = fn();
      checkDeadline(dl, now);
      return r;
    };
    const git = call(() => io.git(dl));
    if (
      !isObj(git) ||
      git.sha !== plan.sourceSha ||
      git.clean !== true ||
      git.checkout !== plan.checkoutPath
    )
      refuse('checkout-mismatch');
    const registry = call(() => io.readRegistry(io.registryRoot, dl));
    const owner = io.lookupEnvironment(registry, plan.slotId);
    if (
      !isObj(owner) ||
      owner.slotId !== plan.slotId ||
      owner.worktreePath !== plan.checkoutPath ||
      owner.namespace !== `offscreen-dev-${plan.slotId.slice(4)}`
    )
      refuse('owner-mismatch');
    // Optional roles: only an absent record or a verified parked record with
    // no session selection (live resources are refused by the target probe).
    for (const k of ['agentWorker', 'apiFoundation']) {
      const rec = owner[k];
      if (rec === undefined || rec === null) continue;
      if (!isObj(rec) || rec.selected === true)
        refuse('optional-role-selected');
      if (rec.phase !== 'parked' || rec.desiredReplicas !== 0)
        refuse(
          typeof rec.phase === 'string'
            ? 'optional-role-active'
            : 'optional-role-unknown',
        );
    }
    const tenant = io.deriveTenant(plan.slotId);
    if (tenant?.database !== `dev_${plan.slotId.slice(4)}`)
      refuse('tenant-mismatch');
    const read = call(() => io.readSession(io.sessionRoot, plan.slotId, dl));
    if (!isObj(read) || read.state !== 'present' || read.pending === true)
      refuse('session-unavailable');
    const session = read.session;
    if (
      session.agentWorker !== undefined ||
      session.apiFoundation !== undefined
    )
      refuse('optional-role-selected');
    const own = call(() => io.observeOwnership({ owner, session }, dl));
    if (!isObj(own) || own.state !== 'active') refuse('ownership-not-active');
    for (const f of ['parked', 'released', 'stopped', 'parkIncomplete'])
      if (session[f] === true) refuse('session-not-current');
    const fixture = session.d08Fixture;
    let mode;
    if (
      fixture === undefined ||
      fixture === null ||
      fixture.phase === 'disabled'
    )
      mode = 'ordinary-disabled';
    else if (fixture.phase === 'active') mode = 'selected-enabled';
    else refuse('fixture-phase');
    const scope = {
      owner,
      session,
      mode,
      namespaceUid: plan.namespaceUid,
      plan,
    };
    if (mode === 'selected-enabled') {
      if (fixture.namespaceUid !== plan.namespaceUid)
        refuse('namespace-uid-mismatch');
    }
    const sel = selectNativeApiTarget(scope, io, dl);
    if (!sel.ok) return sel;
    // Final fresh reread of Git, owner and session from the same root.
    const git2 = call(() => io.git(dl));
    const owner2 = io.lookupEnvironment(
      call(() => io.readRegistry(io.registryRoot, dl)),
      plan.slotId,
    );
    const read2 = call(() => io.readSession(io.sessionRoot, plan.slotId, dl));
    if (
      !isObj(git2) ||
      !deepEqual(git2, git) ||
      !deepEqual(owner2, owner) ||
      !isObj(read2) ||
      read2.state !== 'present' ||
      read2.pending === true ||
      !deepEqual(read2.session, session)
    )
      refuse('scope-drift');
    return {
      ok: true,
      owner,
      session,
      mode,
      namespaceUid: plan.namespaceUid,
      apiTarget: sel.target,
    };
  });
}

/* --------------------------------------------------------------- receipt -- */

export const RECEIPT_PHASES = Object.freeze([
  'planned',
  'absent-proved',
  'seeded',
  'seed-uncertain',
  'parked',
  'enabled',
  'session-uncertain',
  'fault-uncertain',
  'disabled',
  'cleanup-uncertain',
  'complete',
]);
const RECEIPT_KEYS = Object.freeze([
  'version',
  'runId',
  'sourceSha',
  'slotId',
  'namespaceUid',
  'checkoutPath',
  'phase',
  'emails',
  'users',
  'sessions',
  'seedSha256',
  'pendingOperation',
  'proofCodes',
]);
const UNCERTAIN = Object.freeze({
  'seed-uncertain': ['seed'],
  'session-uncertain': ['expire', 'revoke'],
  'fault-uncertain': ['fault'],
  'cleanup-uncertain': ['cleanup'],
});
const KNOWN = ['seeded', 'parked', 'enabled', 'disabled'];
const TRANSITIONS = Object.freeze({
  planned: ['absent-proved'],
  'absent-proved': ['seed-uncertain'],
  'seed-uncertain': ['seeded', 'absent-proved'],
  seeded: ['parked', 'session-uncertain'],
  parked: ['enabled', 'session-uncertain'],
  enabled: ['disabled', 'session-uncertain', 'fault-uncertain'],
  disabled: ['session-uncertain', 'cleanup-uncertain'],
  'session-uncertain': KNOWN,
  // Only ordinary settlement or the witnessed owner-stop exit are legal.
  'fault-uncertain': ['enabled', 'disabled'],
  'cleanup-uncertain': ['complete', 'disabled'],
  complete: [],
});
/** Static allowlist of proof codes a receipt transition may append. */
export const PROOF_CODES = Object.freeze([
  'absence-proved',
  'seed-verified',
  'expiry-verified',
  'revoke-verified',
  'cleanup-verified',
  'fault-released',
  'owner-stopped',
]);
const SESSION_OWNER = Object.freeze({ A1: 'A', A2: 'A', B1: 'B' });

/** @param {string} runId */
export function nativeEmails(runId) {
  return {
    A: { email: `d08-${runId}-a@example.invalid`, name: `D08 ${runId} A` },
    B: { email: `d08-${runId}-b@example.invalid`, name: `D08 ${runId} B` },
  };
}

/**
 * Closed receipt validator. Throws Refusal.
 * @param {any} r
 */
function validateReceipt(r) {
  if (!isObj(r) || !exactKeys(r, RECEIPT_KEYS)) refuse('receipt-keys');
  if (
    r.version !== 1 ||
    !UUID.test(r.runId) ||
    !SHA40.test(r.sourceSha) ||
    !SLOT.test(r.slotId) ||
    !UUID.test(r.namespaceUid) ||
    typeof r.checkoutPath !== 'string' ||
    !isAbsolute(r.checkoutPath) ||
    !RECEIPT_PHASES.includes(r.phase)
  )
    refuse('receipt-invalid');
  const em = nativeEmails(r.runId);
  if (!deepEqual(r.emails, { A: em.A.email, B: em.B.email }))
    refuse('receipt-emails');
  if (r.seedSha256 !== null && !SHA256.test(r.seedSha256))
    refuse('receipt-seed');
  if (
    !Array.isArray(r.proofCodes) ||
    r.proofCodes.length > 64 ||
    r.proofCodes.some(
      (c) => typeof c !== 'string' || !/^[a-z0-9-]{1,48}$/.test(c),
    )
  )
    refuse('receipt-proof-codes');
  const pre = ['planned', 'absent-proved', 'seed-uncertain'].includes(r.phase);
  if (pre) {
    if (r.users !== null || r.sessions !== null) refuse('receipt-identity');
  } else if (r.users === null || r.sessions === null) {
    refuse('receipt-identity');
  }
  if (!pre) {
    if (
      !isObj(r.users) ||
      !exactKeys(r.users, ['A', 'B']) ||
      !isObj(r.sessions) ||
      !exactKeys(r.sessions, ['A1', 'A2', 'B1'])
    )
      refuse('receipt-identity');
    for (const k of ['A', 'B']) {
      const u = r.users[k];
      if (
        !isObj(u) ||
        !exactKeys(u, ['id', 'email', 'name']) ||
        !OPAQUE_ID.test(u.id) ||
        u.email !== em[k].email ||
        u.name !== em[k].name
      )
        refuse('receipt-identity');
    }
    if (r.users.A.id === r.users.B.id) refuse('receipt-identity');
    const ids = new Set();
    for (const [k, s] of Object.entries(r.sessions)) {
      if (
        !isObj(s) ||
        !exactKeys(s, ['id', 'userId', 'state', 'expiredAt']) ||
        !OPAQUE_ID.test(s.id) ||
        s.userId !== r.users[SESSION_OWNER[k]].id ||
        !['valid', 'expired', 'revoked'].includes(s.state) ||
        (s.state === 'expired'
          ? typeof s.expiredAt !== 'string' || s.expiredAt.length > 40
          : s.expiredAt !== null) ||
        (k !== 'A1' && s.state === 'expired') ||
        (k !== 'B1' && s.state === 'revoked')
      )
        refuse('receipt-sessions');
      ids.add(s.id);
    }
    if (ids.size !== 3) refuse('receipt-sessions');
  }
  const u = UNCERTAIN[r.phase];
  if (u) {
    const p = r.pendingOperation;
    if (
      !isObj(p) ||
      !exactKeys(p, ['operationId', 'op', 'sessionKey']) ||
      !UUID.test(p.operationId) ||
      !u.includes(p.op) ||
      p.sessionKey !==
        (p.op === 'expire' ? 'A1' : p.op === 'revoke' ? 'B1' : null)
    )
      refuse('receipt-pending');
  } else if (r.pendingOperation !== null) refuse('receipt-pending');
}

/** @param {any} r */
export function serializeReceipt(r) {
  validateReceipt(r);
  const ordered = {};
  for (const k of RECEIPT_KEYS) ordered[k] = r[k];
  return `${JSON.stringify(ordered)}\n`;
}

const SHUTDOWN_PROOF = Object.freeze([
  'borrowerSettled',
  'drainOrder',
  'parkedDisabled',
  'sameOwner',
]);
/** Witnesses minted by the host in this process; never deserialized. */
const witnesses = new WeakSet();

/**
 * Host-only constructor of the closed shutdown witness. A plain object, a
 * plan or a request value is never a member of the private registry.
 * @param {{operationId: string, kind: 'owner-stopped', proof: Record<string, boolean>, originalLock: any, replacementLock: any}} f
 */
export function createShutdownWitness(f) {
  const w = Object.freeze({
    operationId: f.operationId,
    kind: f.kind,
    proof: Object.freeze({ ...f.proof }),
    originalLock: f.originalLock,
    replacementLock: f.replacementLock,
  });
  witnesses.add(w);
  return w;
}

/** @param {any} lock */
const lockIdentity = (lock) => `${lock?.registryRoot}\u0000${lock?.slotId}`;

/**
 * The only fault-uncertain -> disabled exit: a positively settled owner stop.
 * @param {any} prior @param {any} next @param {any} opts
 */
function validateShutdownTransition(prior, next, opts) {
  const w = opts.shutdownWitness;
  const p = prior.pendingOperation;
  if (!isObj(w) || !witnesses.has(w)) refuse('shutdown-witness');
  if (
    !isObj(p) ||
    p.op !== 'fault' ||
    w.operationId !== p.operationId ||
    w.kind !== 'owner-stopped'
  )
    refuse('shutdown-witness');
  if (
    !isObj(w.proof) ||
    !exactKeys(w.proof, SHUTDOWN_PROOF) ||
    !SHUTDOWN_PROOF.every((k) => w.proof[k] === true)
  )
    refuse('shutdown-witness');
  const { originalLock: a, replacementLock: b } = w;
  if (
    !a ||
    !b ||
    a === b ||
    typeof a.isHeld !== 'function' ||
    typeof b.isHeld !== 'function' ||
    a.isHeld() !== false ||
    b.isHeld() !== true ||
    opts.slotLock !== b ||
    lockIdentity(a) !== lockIdentity(b) ||
    lockIdentity(a).includes('undefined')
  )
    refuse('shutdown-lock');
  if (
    !Number.isFinite(opts.deadlineAt) ||
    typeof opts.now !== 'function' ||
    opts.now() > opts.deadlineAt
  )
    refuse('shutdown-deadline');
  if (!deepEqual(prior.sessions, next.sessions)) refuse('transition-refused');
  if (
    !deepEqual(next.proofCodes, [...prior.proofCodes, 'owner-stopped']) ||
    next.pendingOperation !== null
  )
    refuse('receipt-proof-codes');
}

/**
 * Validates a single closed transition between two valid receipts.
 * @param {any} prior @param {any} next @param {any} opts
 */
function validateTransition(prior, next, opts) {
  for (const k of [
    'version',
    'runId',
    'sourceSha',
    'slotId',
    'namespaceUid',
    'checkoutPath',
  ])
    if (prior[k] !== next[k]) refuse('receipt-scope-changed');
  if (!deepEqual(prior.emails, next.emails)) refuse('receipt-scope-changed');
  if (prior.users !== null && !deepEqual(prior.users, next.users))
    refuse('receipt-identity-replaced');
  if (
    prior.seedSha256 !== null &&
    prior.seedSha256 !== next.seedSha256 &&
    !(opts.noProceed && next.phase === 'absent-proved')
  )
    refuse('receipt-seed-changed');
  if (prior.sessions !== null) {
    for (const k of ['A1', 'A2', 'B1']) {
      const a = prior.sessions[k];
      const b = next.sessions?.[k];
      if (!b || a.id !== b.id || a.userId !== b.userId)
        refuse('receipt-identity-replaced');
      if (a.state !== b.state && a.state !== 'valid')
        refuse('receipt-session-regressed');
      if (a.state !== 'valid' && !deepEqual(a, b))
        refuse('receipt-session-regressed');
    }
  }
  // Proof codes are append-only from the static allowlist; the shutdown code
  // belongs solely to the witnessed fault-uncertain -> disabled exit.
  if (
    next.proofCodes.length < prior.proofCodes.length ||
    !prior.proofCodes.every((c, i) => next.proofCodes[i] === c)
  )
    refuse('receipt-proof-codes');
  const added = next.proofCodes.slice(prior.proofCodes.length);
  const shutdown =
    prior.phase === 'fault-uncertain' && next.phase === 'disabled';
  if (
    added.some(
      (c) => !PROOF_CODES.includes(c) || (c === 'owner-stopped' && !shutdown),
    )
  )
    refuse('receipt-proof-codes');
  if (opts.shutdownWitness !== undefined && !shutdown)
    refuse('shutdown-witness');
  if (prior.phase === next.phase) {
    // Same-phase progress only: no pending, proof codes may grow, session state
    // may advance (after an intent already recorded) never here; seed/absent proof.
    if (prior.pendingOperation !== null || next.pendingOperation !== null)
      refuse('transition-refused');
    if (!deepEqual(prior.sessions, next.sessions)) refuse('transition-refused');
    return;
  }
  if (!TRANSITIONS[prior.phase].includes(next.phase))
    refuse('transition-refused');
  if (shutdown) validateShutdownTransition(prior, next, opts);
  if (prior.phase === 'session-uncertain' && !opts.noProceed) {
    const op = prior.pendingOperation.op;
    const settled =
      op === 'expire'
        ? next.sessions.A1.state === 'expired'
        : next.sessions.B1.state === 'revoked';
    if (!settled) refuse('transition-refused');
  }
  if (
    prior.phase === 'seed-uncertain' &&
    next.phase === 'absent-proved' &&
    !opts.noProceed
  )
    refuse('transition-refused');
  if (
    prior.phase === 'cleanup-uncertain' &&
    next.phase === 'disabled' &&
    !opts.noProceed
  )
    refuse('transition-refused');
  // Intent entry: pending operation must be fresh and not equal prior's.
  if (UNCERTAIN[next.phase]) {
    if (UNCERTAIN[prior.phase]) refuse('transition-refused');
    if (next.phase === 'seed-uncertain' && next.seedSha256 === null)
      refuse('transition-refused');
    if (next.phase !== 'seed-uncertain' && prior.users === null)
      refuse('transition-refused');
    // Unchanged session metadata at intent time.
    if (!deepEqual(prior.sessions, next.sessions)) refuse('transition-refused');
  }
  if (
    UNCERTAIN[prior.phase] &&
    next.phase === 'seeded' &&
    prior.phase === 'seed-uncertain'
  ) {
    if (next.users === null || next.sessions === null)
      refuse('transition-refused');
    if (Object.values(next.sessions).some((s) => s.state !== 'valid'))
      refuse('transition-refused');
  }
  if (
    next.phase === 'complete' &&
    (next.sessions.A1.state === 'valid' || next.sessions.B1.state !== 'revoked')
  )
    refuse('transition-refused');
}

/**
 * Creates (prior=null) or CAS-replaces the private run receipt.
 * `io.fs` default is node:fs; `io.dirMode` etc fixed by this function.
 *
 * @param {string} path
 * @param {any} prior
 * @param {any} next
 * @param {{fs?: Record<string, Function>, noProceed?: boolean, slotLock?: any, shutdownWitness?: any, deadlineAt?: number, now?: () => number}} [io]
 */
export function writeRunReceipt(path, prior, next, io = {}) {
  return guarded(() => {
    const fs = io.fs ?? defaultReceiptFs();
    if (!io.slotLock || io.slotLock.isHeld?.() !== true)
      refuse('lock-not-held');
    const nextBytes = serializeReceipt(next);
    if (prior === null) {
      if (next.phase !== 'planned') refuse('transition-refused');
      fs.mkdirPrivate(dirname(path));
      fs.createExclusive(path, nextBytes);
      if (fs.readText(path) !== nextBytes) refuse('receipt-readback');
      return { ok: true, receipt: next };
    }
    const priorBytes = serializeReceipt(prior);
    validateTransition(prior, next, io);
    let onDisk;
    try {
      onDisk = fs.readText(path);
    } catch {
      return refuse('receipt-unreadable');
    }
    if (onDisk !== priorBytes) refuse('receipt-prior-mismatch');
    fs.replaceAtomic(path, nextBytes);
    if (fs.readText(path) !== nextBytes) refuse('receipt-readback');
    return { ok: true, receipt: next };
  });
}

export const RECEIPT_MAX_BYTES = 64 * 1024;

/** @param {string} dir @param {number} uid */
function assertPrivateDir(dir, uid) {
  let st;
  try {
    st = lstatSync(dir);
  } catch {
    return refuse('receipt-dir');
  }
  if (
    !st.isDirectory() ||
    st.isSymbolicLink() ||
    st.uid !== uid ||
    (st.mode & 0o077) !== 0
  )
    refuse('receipt-dir');
}
/** @param {string} dir */
function fsyncDir(dir) {
  const fd = openSync(dir, fsConstants.O_RDONLY | fsConstants.O_DIRECTORY);
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
/** @param {string} path @param {string} text @param {number} uid */
function writeExclusiveFile(path, text, uid) {
  const fd = openSync(
    path,
    fsConstants.O_WRONLY |
      fsConstants.O_CREAT |
      fsConstants.O_EXCL |
      fsConstants.O_NOFOLLOW,
    0o600,
  );
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.uid !== uid || (st.mode & 0o777) !== 0o600)
      refuse('receipt-file');
    writeSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/**
 * Real filesystem adapter: private slot directory (uid, no symlink, 0700),
 * nonsymlink regular 0600 file, O_NOFOLLOW bounded read, exclusive temp,
 * fsync of file and parent directory. No arbitrary cleanup.
 * @param {{uid?: number|null}} [opts]
 */
export function defaultReceiptFs(opts = {}) {
  const uid = effectiveUid(opts);
  const need = () => (uid === null ? refuse('receipt-owner') : uid);
  return {
    mkdirPrivate(dir) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      assertPrivateDir(dir, need());
    },
    createExclusive(path, text) {
      assertPrivateDir(dirname(path), need());
      writeExclusiveFile(path, text, need());
      fsyncDir(dirname(path));
    },
    readText(path) {
      assertPrivateDir(dirname(path), need());
      const fd = openPrivateNoFollow(path, 'receipt');
      try {
        const bytes = readPrivateDescriptor(
          fd,
          RECEIPT_MAX_BYTES,
          need(),
          'receipt',
        );
        return new TextDecoder('utf-8', {
          fatal: true,
          ignoreBOM: true,
        }).decode(bytes);
      } finally {
        closeSync(fd);
      }
    },
    replaceAtomic(path, text) {
      const dir = dirname(path);
      assertPrivateDir(dir, need());
      const target = lstatSync(path);
      if (
        !target.isFile() ||
        target.isSymbolicLink() ||
        target.uid !== need() ||
        (target.mode & 0o077) !== 0
      )
        refuse('receipt-file');
      const tmp = `${path}.${randomUUID()}.tmp`;
      try {
        writeExclusiveFile(tmp, text, need());
      } catch (error) {
        try {
          unlinkSync(tmp);
        } catch {
          /* own temp may not exist */
        }
        throw error;
      }
      renameSync(tmp, path);
      fsyncDir(dir);
    },
  };
}

/** @param {Record<string, any>} plan */
export function initialRunReceipt(plan) {
  const em = nativeEmails(plan.runId);
  return {
    version: 1,
    runId: plan.runId,
    sourceSha: plan.sourceSha,
    slotId: plan.slotId,
    namespaceUid: plan.namespaceUid,
    checkoutPath: plan.checkoutPath,
    phase: 'planned',
    emails: { A: em.A.email, B: em.B.email },
    users: null,
    sessions: null,
    seedSha256: null,
    pendingOperation: null,
    proofCodes: [],
  };
}

/* -------------------------------------------------------------- capacity -- */

/** Fixed read-only snapshot SQL; identifiers are validated literals. */
function capacitySql(tenant, opened) {
  const db = tenant.database;
  const role = tenant.runtimeRole;
  if (!/^dev_[1-9][0-9]*$/.test(db) || !/^dev_[1-9][0-9]*_run$/.test(role))
    refuse('tenant-identifier');
  const helper = opened
    ? `(SELECT count(*) FROM pg_stat_activity WHERE pid=${opened.backendPid} AND (extract(epoch from backend_start)*1000000)::bigint=${opened.backendStartUs} AND datname='${db}' AND usename='${role}' AND backend_type='client backend')`
    : `0`;
  return `SELECT current_setting('server_version_num'), current_setting('max_connections'), current_setting('superuser_reserved_connections'), COALESCE(current_setting('reserved_connections', true), ''), pg_is_in_recovery()::text, r.rolconnlimit, r.rolcanlogin::text, r.rolsuper::text, d.datconnlimit, d.datallowconn::text, (SELECT count(*) FROM pg_stat_activity WHERE backend_type IN ('client backend','walsender')), (SELECT count(*) FROM pg_stat_activity WHERE usename='${role}' AND backend_type='client backend'), (SELECT count(*) FROM pg_stat_activity WHERE datname='${db}' AND backend_type='client backend'), ${helper} CASE WHEN to_regrole('pg_use_reserved_connections') IS NULL THEN false ELSE pg_has_role(r.oid,to_regrole('pg_use_reserved_connections'),'MEMBER') END::text FROM pg_roles r, pg_database d WHERE r.rolname='${role}' AND d.datname='${db}'`;
}

/**
 * Read-only before/after-open capacity admission.
 *
 * `opened` null = pre-connect (headroom >= 3); `{backendPid,backendStartUs}`
 * = after-open (headroom >= 2, exact helper backend matched). The observer
 * backend is counted by the server and never subtracted. `io`:
 * `run(file,args,opts)`, `deriveTenant(slot)`, `assertReadOnly(queries)`.
 *
 * @param {Record<string, any>} scope
 * @param {null | {backendPid: number, backendStartUs: string}} opened
 * @param {Record<string, any>} io
 */
export function readCapacity(scope, opened, io, deadlineAt) {
  return guarded(() => {
    const now = io.now ?? monotonicNow;
    const bound = resolveDeadline(deadlineAt, now);
    checkDeadline(bound, now);
    if (opened !== null) {
      if (
        !isObj(opened) ||
        !Number.isSafeInteger(opened.backendPid) ||
        opened.backendPid <= 0 ||
        typeof opened.backendStartUs !== 'string' ||
        !/^[1-9][0-9]{0,24}$/.test(opened.backendStartUs)
      )
        refuse('opened-invalid');
    }
    const tenant = io.deriveTenant(scope.owner.slotId);
    const sql = capacitySql(tenant, opened);
    io.assertReadOnly([sql]);
    const kubectl = (args) => {
      const r = io.run(
        'kubectl',
        ['--context', PG_CONTEXT, '-n', PG_NAMESPACE, ...args],
        {
          timeoutMs: budgetMs(bound, now, 5_000),
          maxBuffer: 64 * 1024,
          deadlineAt: bound,
        },
      );
      checkDeadline(bound, now);
      if (
        !isObj(r) ||
        r.error ||
        r.signal ||
        r.status !== 0 ||
        typeof r.stdout !== 'string'
      )
        refuse('capacity-unavailable');
      return r.stdout;
    };
    let pod;
    let cluster;
    try {
      pod = JSON.parse(kubectl(['get', 'pod', PG_POD, '-o', 'json']));
      cluster = JSON.parse(
        kubectl([
          'get',
          'clusters.postgresql.cnpg.io',
          PG_CLUSTER,
          '-o',
          'json',
        ]),
      );
    } catch (e) {
      if (e instanceof Refusal) throw e;
      return refuse('capacity-malformed');
    }
    const ctl = (pod?.metadata?.ownerReferences ?? []).filter(
      (x) => x?.controller === true,
    );
    if (
      pod?.metadata?.name !== PG_POD ||
      cluster?.metadata?.name !== PG_CLUSTER ||
      !UUID.test(String(cluster.metadata.uid)) ||
      !UUID.test(String(pod?.metadata?.uid)) ||
      ctl.length !== 1 ||
      ctl[0].uid !== cluster.metadata.uid ||
      pod.metadata.namespace !== PG_NAMESPACE ||
      cluster.status?.currentPrimary !== PG_POD
    )
      refuse('capacity-not-primary-owned');
    const podIncarnation = JSON.stringify([
      pod.metadata.uid,
      pod.status?.startTime ?? null,
      (pod.status?.containerStatuses ?? []).map((c) => c?.containerID ?? null),
    ]);
    const out = kubectl([
      'exec',
      PG_POD,
      '-c',
      'postgres',
      '--',
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-A',
      '-t',
      '-F',
      '|',
      '-c',
      sql,
    ]);
    const rows = out.split('\n').filter((l) => l.trim() !== '');
    if (rows.length !== 1) refuse('capacity-malformed');
    const f = rows[0].split('|');
    if (f.length !== 15) refuse('capacity-malformed');
    const int = (s) => {
      if (!/^-?[0-9]{1,12}$/.test(s)) refuse('capacity-malformed');
      return Number(s);
    };
    const version = int(f[0]);
    const maxConn = int(f[1]);
    const suReserved = int(f[2]);
    let reserved = 0;
    if (f[3] === '') {
      if (version >= 160000) refuse('capacity-unknown');
    } else reserved = int(f[3]);
    if (f[4] !== 'false') refuse('capacity-not-primary');
    const roleLimit = int(f[5]);
    if (f[6] !== 'true' || f[7] !== 'false' || f[9] !== 'true')
      refuse('capacity-role-ineligible');
    if (f[14] !== 'false') refuse('capacity-role-ineligible');
    const dbLimit = int(f[8]);
    const globalCount = int(f[10]);
    const roleCount = int(f[11]);
    const dbCount = int(f[12]);
    const helperCount = int(f[13]);
    if (
      maxConn <= 0 ||
      suReserved < 0 ||
      reserved < 0 ||
      roleLimit < -1 ||
      dbLimit < -1 ||
      globalCount < 0 ||
      roleCount < 0 ||
      dbCount < 0
    )
      refuse('capacity-unknown');
    const head = {
      global: maxConn - suReserved - reserved - globalCount,
      role: roleLimit === -1 ? Infinity : roleLimit - roleCount,
      db: dbLimit === -1 ? Infinity : dbLimit - dbCount,
    };
    const need = opened === null ? HEADROOM_PRE : HEADROOM_OPENED;
    if (opened !== null && helperCount !== 1)
      refuse('helper-backend-unmatched');
    if (head.global < need || head.role < need || head.db < need)
      refuse('capacity-insufficient');
    return {
      ok: true,
      headroom: head,
      helperMatched: opened !== null,
      identity: Object.freeze({
        clusterUid: cluster.metadata.uid,
        podUid: pod.metadata.uid,
        podIncarnation,
        catalog: f.slice(0, 10).concat(f[14]).join('|'),
      }),
    };
  });
}

/* ------------------------------------------------------------- transport -- */

/** @param {any} frame */
const encodeFrame = (frame) => `${JSON.stringify(frame)}\n`;

/**
 * Real bounded kubectl transport. Used only by the separately authorized
 * native runner. Every operation takes the one absolute monotonic deadline;
 * remaining time is computed immediately before IO and a late completion is
 * refused. `finish` is the only clean terminal: stdin ended, child closed with
 * exit 0, no signal, no overflow, no error, no partial/trailing/extra line.
 *
 * @param {string[]} argv kubectl arguments (without the binary)
 * @param {number} [openDeadlineAt] absolute deadline for the spawn itself
 * @param {{spawn?: Function, now?: () => number}} [deps] test-only seam
 */
export function defaultOpenExec(argv, openDeadlineAt, deps = {}) {
  const now = deps.now ?? monotonicNow;
  if (openDeadlineAt !== undefined) checkDeadline(openDeadlineAt, now);
  const child = (deps.spawn ?? spawn)('kubectl', argv, {
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const lines = [];
  const waiters = [];
  let buf = '';
  let total = 0;
  let ended = false;
  let closed = false;
  let overflow = false;
  let broken = false;
  let exit = null;
  const closers = [];
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const flush = () => {
    while (waiters.length && (lines.length || ended)) {
      const w = waiters.shift();
      clearTimeout(w.timer);
      w.resolve(lines.length ? lines.shift() : null);
    }
  };
  const settleClose = () => {
    while (closers.length) {
      const c = closers.shift();
      clearTimeout(c.timer);
      c.resolve();
    }
  };
  child.stdout.on('data', (chunk) => {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += bytes.length;
    if (total > STDOUT_MAX_BYTES) {
      overflow = true;
      child.kill('SIGKILL');
      ended = true;
      lines.length = 0;
      flush();
      return;
    }
    let text;
    try {
      text = decoder.decode(bytes, { stream: true });
    } catch {
      broken = true;
      child.kill('SIGKILL');
      ended = true;
      flush();
      return;
    }
    buf += text;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      lines.push(buf.slice(0, i));
      buf = buf.slice(i + 1);
    }
    flush();
  });
  child.on('close', (code, signal) => {
    exit = { code, signal };
    closed = true;
    ended = true;
    flush();
    settleClose();
  });
  child.on('error', () => {
    broken = true;
    ended = true;
    flush();
  });
  const remaining = (deadlineAt) => Math.floor(deadlineAt - now());
  return {
    write(text, deadlineAt) {
      return new Promise((resolve) => {
        const ms = remaining(deadlineAt);
        if (!(ms > 0) || ended) {
          resolve(false);
          return;
        }
        let done = false;
        const timer = setTimeout(() => {
          if (!done) {
            done = true;
            resolve(false);
          }
        }, ms);
        try {
          child.stdin.write(text, (err) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            resolve(!err && remaining(deadlineAt) > 0);
          });
        } catch {
          done = true;
          clearTimeout(timer);
          resolve(false);
        }
      });
    },
    read(deadlineAt) {
      return new Promise((resolve) => {
        const ms = remaining(deadlineAt);
        if (!(ms > 0)) {
          resolve(undefined);
          return;
        }
        const w = {
          resolve: (v) => resolve(remaining(deadlineAt) > 0 ? v : undefined),
          timer: setTimeout(() => {
            const i = waiters.indexOf(w);
            if (i >= 0) waiters.splice(i, 1);
            resolve(undefined);
          }, ms),
        };
        waiters.push(w);
        flush();
      });
    },
    async finish(deadlineAt) {
      try {
        child.stdin.end();
      } catch {
        broken = true;
      }
      if (!closed) {
        const ms = remaining(deadlineAt);
        if (!(ms > 0)) {
          child.kill('SIGTERM');
          return false;
        }
        await new Promise((resolve) => {
          const c = { resolve, timer: setTimeout(resolve, ms) };
          closers.push(c);
        });
      }
      if (!closed || remaining(deadlineAt) <= 0) {
        child.kill('SIGTERM');
        return false;
      }
      return (
        exit?.code === 0 &&
        exit.signal === null &&
        !overflow &&
        !broken &&
        buf === '' &&
        lines.length === 0
      );
    },
    close() {
      try {
        child.stdin.end();
      } catch {
        /* closed */
      }
      child.kill('SIGTERM');
    },
  };
}

/* --------------------------------------------------------------- exec -- */

const NEEDS_INTENT_PHASE = Object.freeze({
  seed: 'seed-uncertain',
  expire: 'session-uncertain',
  revoke: 'session-uncertain',
  fault: 'fault-uncertain',
  cleanup: 'cleanup-uncertain',
});
const OP_PRECONDITION = Object.freeze({
  preflight: ['planned'],
  seed: ['absent-proved'],
  verify: ['seeded', 'parked', 'enabled', 'disabled', 'complete'],
  expire: ['seeded', 'parked', 'enabled'],
  revoke: ['seeded', 'parked', 'enabled'],
  cleanup: ['disabled'],
  fault: ['enabled'],
  http: ['seeded', 'parked', 'enabled', 'disabled'],
});

const FRAME_KEYS = Object.freeze({
  opened: {
    required: ['type', 'backendPid', 'backendStartUs', 'operationId', 'sha256'],
    allowed: ['type', 'backendPid', 'backendStartUs', 'operationId', 'sha256'],
  },
  locked: {
    required: ['type', 'operationId', 'sha256'],
    allowed: ['type', 'operationId', 'sha256'],
  },
  blocked: {
    required: ['type', 'operationId', 'sha256'],
    allowed: ['type', 'operationId', 'sha256'],
  },
  terminated: {
    required: ['type', 'operationId', 'sha256'],
    allowed: ['type', 'operationId', 'sha256'],
  },
  released: {
    required: ['type', 'operationId', 'sha256'],
    allowed: ['type', 'operationId', 'sha256'],
  },
  aborted: {
    required: ['type', 'operationId', 'sha256'],
    allowed: ['type', 'operationId', 'sha256'],
  },
  result: {
    required: ['type', 'result', 'operationId', 'sha256'],
    allowed: ['type', 'result', 'operationId', 'sha256'],
  },
  refused: {
    required: ['type', 'operationId', 'sha256'],
    allowed: ['type', 'code', 'operationId', 'sha256'],
  },
});

/** @param {any} frame @param {string} operationId @param {string} sha */
const correlated = (frame, operationId, sha) =>
  isObj(frame) && frame.operationId === operationId && frame.sha256 === sha;

/** Validates one mutation/verify result against the exact recorded identity. */
function validateResult(op, request, result, prior) {
  if (!isObj(result)) refuse('result-invalid');
  const em = nativeEmails(request.runId);
  if (op === 'preflight') {
    if (result.absent !== true) refuse('result-invalid');
    return;
  }
  if (op === 'seed') {
    const { users, sessions } = result;
    if (!isObj(users) || !isObj(sessions)) refuse('result-invalid');
    for (const k of ['A', 'B']) {
      const u = users[k];
      if (
        !isObj(u) ||
        !OPAQUE_ID.test(u.id) ||
        u.email !== em[k].email ||
        u.name !== em[k].name
      )
        refuse('result-invalid');
    }
    const ids = new Set([users.A.id, users.B.id]);
    for (const [k, owner] of Object.entries(SESSION_OWNER)) {
      const s = sessions[k];
      if (!isObj(s) || !OPAQUE_ID.test(s.id) || s.userId !== users[owner].id)
        refuse('result-invalid');
      ids.add(s.id);
    }
    if (ids.size !== 5) refuse('result-invalid');
    return;
  }
  if (op === 'verify') {
    if (request.verifyMode === 'clean') {
      if (result.clean !== true) refuse('result-invalid');
      return;
    }
    if (!isObj(result.sessions)) refuse('result-invalid');
    for (const k of ['A1', 'A2', 'B1']) {
      const want = prior.sessions[k];
      const got = result.sessions[k];
      if (
        !isObj(got) ||
        got.id !== want.id ||
        got.userId !== want.userId ||
        got.state !== want.state
      )
        refuse('result-invalid');
    }
    return;
  }
  if (op === 'expire') {
    if (
      result.sessionKey !== 'A1' ||
      result.state !== 'expired' ||
      typeof result.expiredAt !== 'string'
    )
      refuse('result-invalid');
    return;
  }
  if (op === 'revoke') {
    if (result.sessionKey !== 'B1' || result.state !== 'revoked')
      refuse('result-invalid');
    return;
  }
  if (op === 'cleanup') {
    if (result.cleaned !== true || result.verified !== true)
      refuse('result-invalid');
    return;
  }
  if (op === 'fault') return;
  if (op === 'http') {
    if (!exactKeys(result, HTTP_RESULT_KEYS)) refuse('result-invalid');
    const bounded = (v) =>
      v === null || (typeof v === 'string' && Buffer.byteLength(v) <= 256);
    if (
      !Number.isInteger(result.status) ||
      result.status < 100 ||
      result.status > 599 ||
      !bounded(result.marker) ||
      !bounded(result.tag) ||
      !bounded(result.contentType) ||
      !Number.isSafeInteger(result.setCookieCount) ||
      result.setCookieCount < 0 ||
      result.setCookieCount > 64 ||
      typeof result.hasLocation !== 'boolean' ||
      typeof result.hasETag !== 'boolean' ||
      typeof result.hasLastModified !== 'boolean' ||
      typeof result.redirected !== 'boolean' ||
      !Number.isSafeInteger(result.bytes) ||
      result.bytes < 0 ||
      result.bytes > HTTP_TEXT_MAX_BYTES ||
      typeof result.text !== 'string' ||
      result.text.startsWith('\uFEFF') ||
      !result.text.isWellFormed() ||
      Buffer.byteLength(result.text) !== result.bytes
    )
      refuse('result-invalid');
    return;
  }
  refuse('result-invalid');
}

/** @param {any} prior @param {string} op @param {any} result @param {string} to */
function advanceReceipt(prior, op, request, result, resolvedPhase) {
  const next = clone(prior);
  next.pendingOperation = null;
  next.phase = resolvedPhase;
  if (op === 'preflight')
    next.proofCodes = [...prior.proofCodes, 'absence-proved'];
  if (op === 'seed') {
    next.users = {
      A: {
        id: result.users.A.id,
        email: result.users.A.email,
        name: result.users.A.name,
      },
      B: {
        id: result.users.B.id,
        email: result.users.B.email,
        name: result.users.B.name,
      },
    };
    next.sessions = {};
    for (const [k] of Object.entries(SESSION_OWNER))
      next.sessions[k] = {
        id: result.sessions[k].id,
        userId: result.sessions[k].userId,
        state: 'valid',
        expiredAt: null,
      };
    next.proofCodes = [...prior.proofCodes, 'seed-verified'];
  }
  if (op === 'expire') {
    next.sessions.A1 = {
      ...prior.sessions.A1,
      state: 'expired',
      expiredAt: result.expiredAt,
    };
    next.proofCodes = [...prior.proofCodes, 'expiry-verified'];
  }
  if (op === 'revoke') {
    next.sessions.B1 = {
      ...prior.sessions.B1,
      state: 'revoked',
      expiredAt: null,
    };
    next.proofCodes = [...prior.proofCodes, 'revoke-verified'];
  }
  if (op === 'cleanup')
    next.proofCodes = [...prior.proofCodes, 'cleanup-verified'];
  return next;
}

/**
 * The only host exec adapter.
 *
 * `options`: `{plan, receiptPath, priorReceipt, slotLock, io, onFaultLocked?}`.
 * `io`: `observe()` (fresh {ok,apiTarget} scope), `capacity(scope,opened)`,
 * `helper()` -> {bytes}, `openExec(argv)` -> `{write,read,close}`, `now()`
 * monotonic ms, `randomUUID()`, `writeReceipt(prior,next,opts)`.
 *
 * @param {Record<string, any>} scope
 * @param {Record<string, any>} request `{op, mode?, sessionKey?, http?}`
 * @param {Record<string, any>} options
 */
export async function execNativeFixture(scope, request, options) {
  const { plan, priorReceipt, slotLock, io } = options;
  let receipt = priorReceipt;
  /** @param {string} reason @param {boolean} [uncertain] */
  const fail = (reason, uncertain = false) => ({
    ok: false,
    reason,
    receipt,
    uncertain,
  });
  let session = null;
  try {
    if (!slotLock || slotLock.isHeld?.() !== true) return fail('lock-not-held');
    if (!isObj(scope) || scope.mode === undefined || !isObj(scope.apiTarget))
      return fail('scope-invalid');
    if (!isObj(request) || !OPS.includes(request.op)) return fail('op-invalid');
    validateReceipt(receipt);
    const op = request.op;
    if (
      receipt.runId !== plan.runId ||
      receipt.sourceSha !== plan.sourceSha ||
      receipt.slotId !== plan.slotId ||
      receipt.namespaceUid !== plan.namespaceUid ||
      receipt.namespaceUid !== scope.namespaceUid
    )
      return fail('receipt-scope');
    if (!OP_PRECONDITION[op].includes(receipt.phase))
      return fail('out-of-order');
    if (op === 'verify' && !['sessions', 'clean'].includes(request.mode))
      return fail('request-invalid');
    if (
      op === 'verify' &&
      (request.mode === 'clean') !== (receipt.phase === 'complete')
    )
      return fail('out-of-order');
    if (
      op === 'expire' &&
      (request.sessionKey !== 'A1' || receipt.sessions.A1.state !== 'valid')
    )
      return fail('request-invalid');
    if (
      op === 'revoke' &&
      (request.sessionKey !== 'B1' || receipt.sessions.B1.state !== 'valid')
    )
      return fail('request-invalid');
    if (op === 'fault' && typeof options.onFaultLocked !== 'function')
      return fail('fault-callback-missing');
    if (op === 'http' && !isObj(request.http)) return fail('request-invalid');

    const now = io.now;
    const deadlineAt = resolveDeadline(options.deadlineAt, now);
    const isDb = op !== 'http';
    const mutating = MUTATING.has(op);
    const until = (cap) => Math.min(deadlineAt, now() + cap);

    // Fresh same-target fence before any exec.
    checkDeadline(deadlineAt, now);
    const pre = io.observe(deadlineAt);
    checkDeadline(deadlineAt, now);
    if (!pre.ok || !sameNativeTarget(pre.apiTarget, scope.apiTarget))
      return fail('target-drift');
    let capPre = null;
    if (isDb) {
      checkDeadline(deadlineAt, now);
      const cap = io.capacity(scope, null, deadlineAt);
      checkDeadline(deadlineAt, now);
      if (!cap.ok) return fail(cap.reason);
      capPre = cap;
    }

    checkDeadline(deadlineAt, now);
    const helper = io.helper(deadlineAt);
    checkDeadline(deadlineAt, now);
    const bytes = Buffer.from(helper.bytes);
    if (bytes.length === 0 || bytes.length > SOURCE_MAX_BYTES)
      return fail('helper-size');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const operationId = io.randomUUID();
    if (!UUID.test(operationId)) return fail('operation-id');
    const full = {
      version: 1,
      op,
      operationId,
      runId: plan.runId,
      sourceSha: plan.sourceSha,
      slot: plan.slotId,
      mode: scope.mode,
      verifyMode: op === 'verify' ? request.mode : null,
      namespace: scope.owner.namespace,
      namespaceUid: scope.namespaceUid,
      gamePort: scope.owner.ports.game,
      sessionKey: request.sessionKey ?? null,
      users: receipt.users,
      sessions: receipt.sessions,
      http: op === 'http' ? request.http : null,
    };
    const requestText = JSON.stringify(full);
    if (Buffer.byteLength(requestText) > REQUEST_MAX_BYTES)
      return fail('request-too-large');
    const first = encodeFrame({
      sha256,
      sourceB64: bytes.toString('base64'),
      request: full,
    });
    if (Buffer.byteLength(first) > FRAME_MAX_BYTES)
      return fail('frame-too-large');

    const target = scope.apiTarget;
    checkDeadline(deadlineAt, now);
    session = io.openExec(
      [
        '--context',
        KUBE_CONTEXT,
        '-n',
        target.namespace,
        'exec',
        '-i',
        target.podName,
        '-c',
        'api',
        '--',
        'node',
        '--input-type=module',
        '-e',
        NATIVE_BOOTSTRAP,
      ],
      deadlineAt,
    );
    const send = async (frame, bound) => {
      checkDeadline(bound, now);
      return (await session.write(encodeFrame(frame), bound)) === true;
    };
    /** One bounded read: exact frame keys, correlation, never late. */
    const recv = async (bound) => {
      if (!(bound - now() > 0)) return null;
      const raw = await session.read(bound);
      if (raw === undefined || raw === null || !(bound - now() > 0))
        return null;
      try {
        const f = JSON.parse(raw);
        if (!correlated(f, operationId, sha256)) return null;
        const keys = FRAME_KEYS[f.type];
        if (!keys) return null;
        const got = Object.keys(f);
        if (
          !got.every((k) => keys.allowed.includes(k)) ||
          !keys.required.every((k) => got.includes(k))
        )
          return null;
        return f;
      } catch {
        return null;
      }
    };
    /** Terminal EOF/exit proof; only ever a single call per transport. */
    let finished = false;
    const finish = async (bound) => {
      if (finished) return false;
      finished = true;
      if (typeof session.finish !== 'function') return false;
      if (!(bound - now() > 0)) return false;
      return (await session.finish(bound)) === true;
    };
    const targetFresh = (bound) => {
      checkDeadline(bound, now);
      const end = io.observe(deadlineAt);
      checkDeadline(bound, now);
      return end.ok === true && sameNativeTarget(end.apiTarget, target);
    };

    checkDeadline(deadlineAt, now);
    if ((await session.write(first, deadlineAt)) !== true)
      return fail('transport-failed');

    if (!isDb) {
      const frame = await recv(deadlineAt);
      if (!frame) return fail('transport-failed');
      if (frame.type === 'refused') return fail('helper-refused');
      if (frame.type !== 'result') return fail('frame-invalid');
      try {
        validateResult('http', full, frame.result, receipt);
      } catch {
        return fail('result-invalid');
      }
      if (!(await finish(deadlineAt))) return fail('transport-unsettled');
      if (!targetFresh(deadlineAt)) return fail('target-drift');
      return { ok: true, result: frame.result, receipt };
    }

    const opened = await recv(until(OPENED_TO_PROCEED_MS));
    if (!opened) return fail('transport-failed');
    if (opened.type === 'refused') return fail('helper-refused');
    if (
      opened.type !== 'opened' ||
      !Number.isSafeInteger(opened.backendPid) ||
      opened.backendPid <= 0 ||
      typeof opened.backendStartUs !== 'string' ||
      !/^[1-9][0-9]{0,24}$/.test(opened.backendStartUs)
    )
      return fail('frame-invalid');
    const openedReceivedAt = now();
    const admitUntil = Math.min(
      deadlineAt,
      openedReceivedAt + OPENED_TO_PROCEED_MS,
    );
    const abort = async (reason) => {
      const bound = admitUntil - now() > 0 ? admitUntil : until(2_000);
      try {
        if (await send({ type: 'abort', operationId, sha256 }, bound)) {
          const a = await recv(bound);
          if (a?.type === 'aborted') await finish(bound);
        }
      } catch {
        /* abort is best effort; no proceed was sent */
      }
      return fail(reason);
    };
    try {
      checkDeadline(admitUntil, now);
      const post = io.observe(admitUntil);
      checkDeadline(admitUntil, now);
      if (!post.ok || !sameNativeTarget(post.apiTarget, target))
        return await abort('target-drift');
      const cap = io.capacity(
        scope,
        {
          backendPid: opened.backendPid,
          backendStartUs: opened.backendStartUs,
        },
        admitUntil,
      );
      checkDeadline(admitUntil, now);
      if (!cap.ok) return await abort(cap.reason);
      if (
        !isObj(capPre?.identity) ||
        !isObj(cap.identity) ||
        !deepEqual(capPre.identity, cap.identity)
      )
        return await abort('capacity-identity');
    } catch (error) {
      return await abort(error instanceof Refusal ? error.reason : 'deadline');
    }

    // Durable intent before the single proceed.
    const intentPhase = NEEDS_INTENT_PHASE[op];
    const priorKnown = receipt;
    /** No proceed was sent: restore the exact prior known receipt or stay uncertain. */
    const noProceed = async (reason) => {
      await abort(reason);
      if (!intentPhase) return fail(reason);
      try {
        const w = io.writeReceipt(receipt, priorKnown, {
          noProceed: true,
          deadlineAt,
          now,
        });
        if (w.ok) {
          receipt = w.receipt;
          return fail(reason);
        }
      } catch {
        /* retained below */
      }
      return fail(reason, true);
    };
    try {
      checkDeadline(admitUntil, now);
      if (intentPhase) {
        const intent = clone(receipt);
        intent.phase = intentPhase;
        intent.pendingOperation = {
          operationId,
          op,
          sessionKey: op === 'expire' ? 'A1' : op === 'revoke' ? 'B1' : null,
        };
        if (op === 'seed') intent.seedSha256 = sha256;
        const w = io.writeReceipt(receipt, intent, { deadlineAt, now });
        if (!w.ok) return await abort('intent-unpersisted');
        receipt = w.receipt;
      }
      // Immediately fresh held lock + target, then proceed within the window.
      checkDeadline(admitUntil, now);
      if (slotLock.isHeld?.() !== true) refuse('lock-not-held');
      const fence = io.observe(admitUntil);
      checkDeadline(admitUntil, now);
      if (!fence.ok || !sameNativeTarget(fence.apiTarget, target))
        refuse('target-drift');
      checkDeadline(admitUntil, now);
    } catch (error) {
      return await noProceed(
        error instanceof Refusal ? error.reason : 'deadline',
      );
    }
    if (!(await send({ type: 'proceed', operationId, sha256 }, admitUntil))) {
      return fail('ack-lost', mutating);
    }

    let outcome;
    if (op === 'fault') {
      const lockedAt = until(FAULT_LOCK_WATCHDOG_MS);
      const locked = await recv(lockedAt);
      if (!locked || locked.type !== 'locked')
        return fail('fault-not-locked', true);
      const faultUntil = Math.min(deadlineAt, now() + FAULT_LOCK_WATCHDOG_MS);
      let commands = 0;
      let finalKind = null;
      const state = { observed: false, terminated: false, released: false };
      let ticket = null;
      let stopStarted = false;
      const command = async (cmd) => {
        commands += 1;
        if (commands > MAX_FAULT_COMMANDS) refuse('fault-command-budget');
        checkDeadline(faultUntil, now);
        if (cmd === 'terminate' && (!state.observed || state.terminated))
          refuse('fault-order');
        if (cmd === 'release' && (!state.terminated || state.released))
          refuse('fault-order');
        if (cmd === 'observe' && state.terminated) refuse('fault-order');
        if (
          !(await send(
            { type: 'command', cmd, operationId, sha256 },
            faultUntil,
          ))
        )
          refuse('ack-lost');
        const r = await recv(faultUntil);
        const okType =
          cmd === 'observe'
            ? ['blocked', 'refused']
            : cmd === 'terminate'
              ? ['terminated', 'refused']
              : ['released', 'refused'];
        if (!r || !okType.includes(r.type)) refuse('ack-lost');
        if (r.type === 'refused') refuse('fault-refused');
        if (cmd === 'observe') state.observed = true;
        if (cmd === 'terminate') state.terminated = true;
        if (cmd === 'release') state.released = true;
        finalKind = r.type;
        return { type: r.type };
      };
      const shutdownAvailable =
        typeof options.startStopOwner === 'function' &&
        typeof options.completeShutdown === 'function';
      const handleMembers = {
        deadlineAt: faultUntil,
        remainingMs: () => Math.max(0, Math.floor(faultUntil - now())),
        observe: () => command('observe'),
        terminate: () => command('terminate'),
        release: () => command('release'),
      };
      if (shutdownAvailable)
        handleMembers.startStopOwner = () => {
          checkDeadline(faultUntil, now);
          if (
            stopStarted ||
            !state.observed ||
            state.terminated ||
            slotLock.isHeld?.() !== true
          )
            refuse('shutdown-order');
          stopStarted = true;
          ticket = options.startStopOwner({
            originalScope: scope,
            uncertainReceipt: receipt,
            operationId,
            originalLock: slotLock,
            deadlineAt: faultUntil,
          });
          if (!isObj(ticket) && typeof ticket !== 'function')
            refuse('shutdown-ticket');
          return ticket;
        };
      const handle = Object.freeze(handleMembers);
      let cb;
      try {
        cb = await options.onFaultLocked(handle);
      } catch {
        return fail('fault-callback-failed', true);
      }
      if (
        !isObj(cb) ||
        (cb.kind !== 'released' && cb.kind !== 'shutdown-transport')
      )
        return fail('fault-callback-invalid', true);
      if (!state.terminated || !state.released || finalKind !== 'released')
        return fail('fault-final-missing', true);
      if (cb.kind === 'shutdown-transport') {
        if (!shutdownAvailable || !stopStarted || cb.ticket !== ticket)
          return fail('shutdown-ticket-invalid', true);
        if (!(await finish(faultUntil)))
          return fail('transport-unsettled', true);
        let done;
        try {
          done = await options.completeShutdown({
            ticket,
            originalScope: scope,
            uncertainReceipt: receipt,
            transportSettled: true,
          });
        } catch {
          return fail('shutdown-incomplete', true);
        }
        const lock = done?.lock;
        if (
          !isObj(done) ||
          done.ok !== true ||
          !isObj(done.proof) ||
          !exactKeys(done.proof, SHUTDOWN_PROOF) ||
          !SHUTDOWN_PROOF.every((k) => done.proof[k] === true) ||
          !Number.isFinite(done.deadlineAt) ||
          !lock ||
          lock === slotLock ||
          lock.isHeld?.() !== true ||
          lock.slotId !== slotLock.slotId ||
          lock.registryRoot !== slotLock.registryRoot
        )
          return fail('shutdown-incomplete', true);
        const witness = createShutdownWitness({
          operationId,
          kind: 'owner-stopped',
          proof: done.proof,
          originalLock: slotLock,
          replacementLock: lock,
        });
        const next = clone(receipt);
        next.phase = 'disabled';
        next.pendingOperation = null;
        next.proofCodes = [...receipt.proofCodes, 'owner-stopped'];
        const w = io.writeReceipt(receipt, next, {
          slotLock: lock,
          deadlineAt: done.deadlineAt,
          now,
          shutdownWitness: witness,
        });
        if (!w.ok) return fail('receipt-unpersisted', true);
        receipt = w.receipt;
        return { ok: true, result: { kind: 'owner-stopped' }, receipt };
      }
      if (!(await finish(faultUntil))) return fail('transport-unsettled', true);
      outcome = { result: { kind: cb.kind } };
    } else {
      const frame = await recv(deadlineAt);
      if (!frame) return fail('ack-lost', mutating);
      if (frame.type === 'refused') {
        // Refusal after a proceed was sent cannot prove no effect for mutations.
        return fail('helper-refused', mutating);
      }
      if (frame.type !== 'result') return fail('frame-invalid', mutating);
      outcome = { result: frame.result };
      if (!(await finish(deadlineAt)))
        return fail('transport-unsettled', mutating);
    }

    try {
      validateResult(op, full, outcome.result, receipt);
    } catch {
      return fail('result-invalid', mutating);
    }
    if (!targetFresh(deadlineAt)) return fail('target-drift', mutating);
    if (op === 'verify') {
      return { ok: true, result: outcome.result, receipt };
    }
    let resolved;
    if (op === 'seed') resolved = 'seeded';
    else if (op === 'cleanup') resolved = 'complete';
    else if (op === 'preflight') resolved = 'absent-proved';
    else resolved = priorKnown.phase;
    const next = advanceReceipt(receipt, op, full, outcome.result, resolved);
    if (op === 'fault')
      next.proofCodes = [...receipt.proofCodes, 'fault-released'];
    const w = io.writeReceipt(receipt, next, { deadlineAt, now });
    if (!w.ok) return fail('receipt-unpersisted', mutating);
    receipt = w.receipt;
    return { ok: true, result: outcome.result, receipt };
  } catch (error) {
    return fail(
      error instanceof Refusal ? error.reason : 'owner-fault',
      receipt?.pendingOperation !== null &&
        receipt?.pendingOperation !== undefined,
    );
  } finally {
    try {
      session?.close();
    } catch {
      /* already closed */
    }
  }
}

export { Refusal as NativeOwnerRefusal };
