/* global process, setTimeout */
/**
 * D08 E1 native physical adapter composition (R03 T01: host scope and fixture
 * adapters). PRIVATE source: exports only `createNativeIo`; there is no generic
 * executor, shell, arbitrary command, path, URL or cookie argument.
 *
 * Importing has no effect. `createNativeIo(plan, deps)` maps the runner ABI of
 * d08-native.mjs / d08-native-owner.mjs to the pinned dev-environments source.
 * Every blocking physical call applies the one captured absolute monotonic
 * `deadlineAt`: `floor(min(ownCap, deadlineAt - now()))` immediately before
 * dispatch, `<= 0` refuses with no dispatch, and a result returned after the
 * deadline is rejected even when the subprocess status is 0. T02 (CLI, park,
 * partial watcher) and T03/T04 (faults, proofIo, wiring) are NOT in this file
 * yet.
 */
import { Buffer } from 'node:buffer';
import { request as realHttpRequest } from 'node:http';
import {
  spawn as realSpawn,
  spawnSync as realSpawnSync,
} from 'node:child_process';
import { createHash, randomUUID as realRandomUUID } from 'node:crypto';
import {
  lstatSync as realLstatSync,
  readFileSync as realReadFileSync,
  realpathSync as realRealpathSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import {
  assertReadOnlyCatalogSql,
} from '../../dev-environments/src/adapters/dev-sql-catalog-probe.mjs';
import { observeD08Ready } from '../../dev-environments/src/application/d08-ready.mjs';
import {
  classifyD08Inventory,
  inspectD08Layout,
  readD08Inventory,
} from '../../dev-environments/src/application/d08-zero-barrier.mjs';
import {
  observeOwnedLoopbackPortsSync,
  probeLoopbackPortOccupiedSync,
} from '../../dev-environments/src/application/dev-lifecycle.mjs';
import {
  DEV_RUNTIME_FRESHNESS_ROLES,
  parseRemoteRuntimeObservation,
  readinessFromRemoteObservation,
  resolveDevImageConfigIds,
} from '../../dev-environments/src/application/dev-status.mjs';
import {
  parseD08Selection,
  readD08Handoff,
  scrubD08Env,
} from '../../dev-environments/src/domain/d08-fixture.mjs';
import {
  environmentSessionRoot,
  observeV2SessionOwnership,
  readEnvironmentSessionState,
} from '../../dev-environments/src/domain/dev-environment-session.mjs';
import {
  observeProcessIncarnation,
  readProcessStartTicks,
} from '../../dev-environments/src/domain/dev-process-identity.mjs';
import {
  acquireSlotOperationLock,
  liveDevRegistryRoot,
  lookupEnvironment,
  readExistingRegistryV2,
} from '../../dev-environments/src/domain/dev-worktree-registry.mjs';
import { deriveDevSqlTenant } from '../../dev-environments/src/rendering/dev-sql-tenant-contract.mjs';
import { evaluateDevLoadedRuntimeReadiness } from '../../dev-environments/runtime/generation.mjs';
import {
  ALPHA_BODY,
  DEFAULT_CANARY,
  RAW_CASES,
  WEB_ROUTES,
  classifyAnyRefusal,
  classifyMe,
  classifyOk,
  classifyRefusal,
  normalizeObservation,
  observeResponse,
} from './d08-native-browser.mjs';
import {
  SOURCE_MAX_BYTES,
  defaultOpenExec,
  defaultReceiptFs,
  readCapacity,
  serializeReceipt,
} from './d08-native-owner.mjs';

const KUBE_CONTEXT = 'kind-offscreen-dev';
const DEFAULT_COMMAND_CAP_MS = 5_000;
const MAX_COMMAND_CAP_MS = 30_000;
const BUILD_CAP_MS = 120_000;
const GIT_CAP_MS = 5_000;
const DEFAULT_MAX_BUFFER = 1024 * 1024;
const HELPER_RELATIVE =
  'tools/api-integration/dist/test/helpers/d08-native-fixture.js';
const BUILD_ARGV = Object.freeze([
  '--filter',
  '@offscreen/api-integration',
  'build',
]);
const GIT_ARGVS = Object.freeze(
  [
    ['rev-parse', '--show-toplevel'],
    ['rev-parse', 'HEAD'],
    ['--no-optional-locks', 'status', '--porcelain', '--untracked-files=all'],
  ].map((a) => JSON.stringify(a)),
);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA40 = /^[0-9a-f]{40}$/;
const SLOT = /^dev-[1-9][0-9]*$/;
const STARTUP_MAX_MS = 45 * 60_000;
const STARTUP_POLL_MS = 250;
const STOP_CAP_MS = 180_000;
const PARK_READ_CAP_MS = 30_000;
const OUTPUT_DRAIN_MAX = 64 * 1024;
const CLI_RELATIVE = 'tools/dev-environments/src/cli/dev-tilt.mjs';
const RAW_BODY_CAP = 4096;
const HEADER_CAP = 256;
const PROBE_CAP_MS = 3_000;
const ORIGINAL_CAP_MS = 6_000;
const LOG_MAX_EVENTS = 200;
const LOG_LINE_CAP = 8192;
const RAW_PATHS = Object.freeze({
  'duplicate-owner': ['GET', WEB_ROUTES.alpha],
  'duplicate-cookie': ['GET', WEB_ROUTES.alpha],
  'identity-header': ['GET', WEB_ROUTES.alpha],
  query: ['GET', `${WEB_ROUTES.alpha}?x=1`],
  'empty-query': ['GET', `${WEB_ROUTES.alpha}?`],
  'trailing-slash': ['GET', `${WEB_ROUTES.alpha}/`],
  encoded: ['GET', '/api/application/v1/fixtures/%61lpha'],
  'wrong-method': ['POST', WEB_ROUTES.alpha],
  conditional: ['GET', WEB_ROUTES.alpha],
});
const NODE_NAME = /^[a-z0-9][a-z0-9.-]{0,62}$/;

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Result shape for an expired/late physical call (never a success). */
const deadlineResult = () => ({
  status: null,
  signal: null,
  stdout: '',
  stderr: '',
  error: new Error('deadline'),
});

/**
 * @param {Record<string, any>} plan validated native plan
 * @param {Record<string, any>} [deps] test-only primitive injections
 */
export function createNativeIo(plan, deps = {}) {
  if (
    !isObj(plan) ||
    !UUID.test(plan.runId) ||
    !SHA40.test(plan.sourceSha) ||
    !SLOT.test(plan.slotId) ||
    !UUID.test(plan.namespaceUid) ||
    typeof plan.checkoutPath !== 'string' ||
    !plan.checkoutPath.startsWith('/')
  )
    throw new Error('native-io-plan-invalid');

  const spawnSync = deps.spawnSync ?? realSpawnSync;
  const now = deps.now ?? (() => performance.now());
  const randomUUID = deps.randomUUID ?? realRandomUUID;
  const lstat = deps.lstatSync ?? realLstatSync;
  const readFile = deps.readFileSync ?? realReadFileSync;
  const realpath = deps.realpathSync ?? realRealpathSync;
  const spawn = deps.spawnChild ?? realSpawn;
  const httpRequest = deps.httpRequest ?? realHttpRequest;
  const doFetch = deps.fetch ?? ((...a) => globalThis.fetch(...a));
  const sleep =
    deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, Math.max(0, ms))));
  const f = {
    liveDevRegistryRoot,
    readExistingRegistryV2,
    lookupEnvironment,
    acquireSlotOperationLock,
    environmentSessionRoot,
    readEnvironmentSessionState,
    observeV2SessionOwnership,
    observeProcessIncarnation,
    readD08Inventory,
    observeD08Ready,
    readD08Handoff,
    deriveDevSqlTenant,
    parseRemoteRuntimeObservation,
    readinessFromRemoteObservation,
    resolveDevImageConfigIds,
    evaluateDevLoadedRuntimeReadiness,
    readCapacity,
    readProcessStartTicks,
    inspectD08Layout,
    classifyD08Inventory,
    observeOwnedLoopbackPortsSync,
    probeLoopbackPortOccupiedSync,
    assertReadOnlyCatalogSql,
    defaultOpenExec,
    defaultReceiptFs,
    ...(deps.fns ?? {}),
  };

  // Actual checkout: realpath three levels above this script, never cwd/plan.
  const checkout =
    deps.checkoutRoot ??
    realpath(
      resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..'),
    );
  const registryRoot = f.liveDevRegistryRoot();
  const sessionRoot = f.environmentSessionRoot(registryRoot);
  const slotDir = join(sessionRoot, plan.slotId);
  const apiRole = DEV_RUNTIME_FRESHNESS_ROLES.find((r) => r.role === 'api');

  /* ------------------------------------------------------------- deadline -- */

  const remaining = (deadlineAt) => deadlineAt - now();
  const assertLive = (deadlineAt) => {
    if (!Number.isFinite(deadlineAt) || !(remaining(deadlineAt) > 0))
      throw new Error('deadline');
  };
  /** Local (non-spawn) operation: check before and after, never late. */
  const bounded = (deadlineAt, fn) => {
    assertLive(deadlineAt);
    const r = fn();
    assertLive(deadlineAt);
    return r;
  };

  /**
   * The only physical process runner. Fixed known commands, no shell.
   * `opts`: `{timeoutMs?, maxBuffer?, deadlineAt}`.
   */
  const run = (file, args, opts = {}) => {
    if (!Array.isArray(args) || args.some((a) => typeof a !== 'string'))
      throw new Error('command-refused');
    let ownCap = DEFAULT_COMMAND_CAP_MS;
    let cwd;
    if (file === 'kubectl') {
      if (args[0] !== '--context' || args[1] !== KUBE_CONTEXT)
        throw new Error('command-refused');
    } else if (file === 'docker') {
      if (
        args.length !== 5 ||
        args[0] !== 'exec' ||
        !NODE_NAME.test(args[1]) ||
        args[2] !== 'crictl' ||
        args[3] !== 'inspecti'
      )
        throw new Error('command-refused');
    } else if (file === 'git') {
      if (!GIT_ARGVS.includes(JSON.stringify(args)))
        throw new Error('command-refused');
      ownCap = GIT_CAP_MS;
      cwd = checkout;
    } else if (file === 'pnpm') {
      if (JSON.stringify(args) !== JSON.stringify(BUILD_ARGV))
        throw new Error('command-refused');
      ownCap = BUILD_CAP_MS;
      cwd = checkout;
    } else throw new Error('command-refused');
    const asked = opts.timeoutMs ?? opts.timeout;
    const cap = Math.min(
      Number.isFinite(asked) && asked > 0 ? asked : ownCap,
      file === 'pnpm' ? BUILD_CAP_MS : MAX_COMMAND_CAP_MS,
    );
    const deadlineAt = opts.deadlineAt;
    if (!Number.isFinite(deadlineAt)) throw new Error('deadline-missing');
    const timeout = Math.floor(Math.min(cap, remaining(deadlineAt)));
    if (!(timeout > 0)) return deadlineResult();
    const result = spawnSync(file, args, {
      encoding: 'utf8',
      timeout,
      maxBuffer:
        Number.isSafeInteger(opts.maxBuffer) && opts.maxBuffer > 0
          ? opts.maxBuffer
          : DEFAULT_MAX_BUFFER,
      shell: false,
      ...(cwd === undefined ? {} : { cwd }),
    });
    // Late result never authorizes anything, even with status 0.
    if (!(remaining(deadlineAt) > 0)) return deadlineResult();
    return result;
  };

  /** Nested `run(args, opts)` for readD08Inventory / observeD08Ready (kubectl). */
  const nestedKubectl = (deadlineAt) => (args, opts = {}) =>
    run('kubectl', args, {
      timeoutMs: opts.timeoutMs ?? opts.timeout,
      maxBuffer: opts.maxBuffer,
      deadlineAt,
    });
  /** `spawnSync`-shaped adapter for resolveDevImageConfigIds. */
  const nestedSpawn = (deadlineAt) => (file, args, opts = {}) =>
    run(file, args, {
      timeoutMs: opts.timeout ?? opts.timeoutMs,
      maxBuffer: opts.maxBuffer,
      deadlineAt,
    });
  const resolveImageIds = (image, deadlineAt) =>
    bounded(deadlineAt, () =>
      f.resolveDevImageConfigIds(image, nestedSpawn(deadlineAt)),
    );

  /* ------------------------------------------------------------ git/build -- */

  const text = (r) => {
    if (
      !isObj(r) ||
      r.error ||
      r.signal ||
      r.status !== 0 ||
      typeof r.stdout !== 'string'
    )
      throw new Error('command-failed');
    return r.stdout;
  };
  const git = (deadlineAt) => {
    assertLive(deadlineAt);
    const g = (args) => text(run('git', args, { deadlineAt }));
    const top = realpath(g(['rev-parse', '--show-toplevel']).trim());
    const sha = g(['rev-parse', 'HEAD']).trim();
    const dirty = g([
      '--no-optional-locks',
      'status',
      '--porcelain',
      '--untracked-files=all',
    ]);
    assertLive(deadlineAt);
    if (top !== checkout) throw new Error('foreign-checkout');
    return { sha, clean: dirty === '', checkout: top };
  };

  let helperState = null;
  const readHelperBytes = () => {
    const path = join(checkout, HELPER_RELATIVE);
    const st = lstat(path);
    if (!st.isFile() || st.isSymbolicLink()) throw new Error('helper-not-file');
    if (st.size === 0 || st.size > SOURCE_MAX_BYTES)
      throw new Error('helper-size');
    const bytes = readFile(path);
    if (bytes.length === 0 || bytes.length > SOURCE_MAX_BYTES)
      throw new Error('helper-size');
    return Buffer.from(bytes);
  };
  const assertCheckout = (deadlineAt) => {
    const g = git(deadlineAt);
    if (
      g.sha !== plan.sourceSha ||
      g.clean !== true ||
      g.checkout !== plan.checkoutPath
    )
      throw new Error('checkout-mismatch');
  };
  /**
   * Fixed prebuild of the exact helper before any slot mutation (own 120s
   * bound, not inside a DB operation). No stale dist fallback.
   */
  const prepareHelper = () => {
    const deadlineAt = now() + BUILD_CAP_MS;
    assertCheckout(deadlineAt);
    text(run('pnpm', [...BUILD_ARGV], { deadlineAt, timeoutMs: BUILD_CAP_MS }));
    assertCheckout(deadlineAt);
    const bytes = readHelperBytes();
    assertLive(deadlineAt);
    helperState = {
      bytes,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
    return { ok: true, sha256: helperState.sha256 };
  };
  const helper = (deadlineAt) =>
    bounded(deadlineAt, () => {
      if (helperState === null) throw new Error('helper-not-prepared');
      const bytes = readHelperBytes();
      if (createHash('sha256').update(bytes).digest('hex') !== helperState.sha256)
        throw new Error('helper-changed');
      return { bytes: Buffer.from(helperState.bytes) };
    });

  /* ------------------------------------------------------------ scope I/O -- */

  const ownership = (owner, session) =>
    f.observeV2SessionOwnership({ owner, session, checkout: plan.checkoutPath });
  const unknownProc = { state: 'unknown', pid: null, processStartTicks: null };
  const scopeIo = {
    now,
    registryRoot,
    sessionRoot,
    git,
    readRegistry: (root, deadlineAt) =>
      bounded(deadlineAt, () => f.readExistingRegistryV2(root)),
    lookupEnvironment: (snapshot, slot) => f.lookupEnvironment(snapshot, slot),
    readSession: (root, slot, deadlineAt) =>
      bounded(deadlineAt, () => f.readEnvironmentSessionState(root, slot)),
    observeOwnership: (input, deadlineAt) =>
      bounded(deadlineAt, () => ownership(input.owner, input.session)),
    deriveTenant: (slot) => f.deriveDevSqlTenant(slot),
    readInventory: (owner, deadlineAt) =>
      bounded(deadlineAt, () =>
        f.readD08Inventory(owner, { run: nestedKubectl(deadlineAt) }),
      ),
    resolveImageIds,
    observeReady: (scope, deadlineAt) =>
      bounded(deadlineAt, () => {
        let handoff;
        try {
          handoff = f.readD08Handoff(
            sessionRoot,
            scope.session,
            scope.owner,
            plan.namespaceUid,
          );
        } catch {
          return { ok: false, reason: 'handoff-invalid' };
        }
        return f.observeD08Ready({
          owner: scope.owner,
          session: scope.session,
          handoff,
          run: nestedKubectl(deadlineAt),
          resolveImageIds: (image) => resolveImageIds(image, deadlineAt),
          observeProcess: (record) =>
            bounded(deadlineAt, () => f.observeProcessIncarnation(record)),
        });
      }),
    observeProcesses: (scope, deadlineAt) =>
      bounded(deadlineAt, () => {
        const own = ownership(scope.owner, scope.session);
        if (!isObj(own) || own.state !== 'active')
          return { tilt: unknownProc, forward: unknownProc };
        return { tilt: own.tilt, forward: own.forward };
      }),
    run: (file, args, opts) => run(file, args, opts),
    parseRuntime: (execResult) => f.parseRemoteRuntimeObservation(execResult),
    runtimeReadiness: (observation, slot) =>
      f.readinessFromRemoteObservation(
        apiRole,
        observation,
        f.evaluateDevLoadedRuntimeReadiness,
        slot,
      ),
  };

  /* ---------------------------------------------------------- fixture I/O -- */

  const fixtureIo = {
    now,
    randomUUID: () => randomUUID(),
    capacity: (scope, opened, deadlineAt) =>
      f.readCapacity(
        scope,
        opened,
        {
          now,
          run,
          deriveTenant: (slot) => f.deriveDevSqlTenant(slot),
          assertReadOnly: f.assertReadOnlyCatalogSql,
        },
        deadlineAt,
      ),
    helper,
    openExec: (argv, deadlineAt) =>
      f.defaultOpenExec(argv, deadlineAt, {
        now,
        ...(deps.spawn === undefined ? {} : { spawn: deps.spawn }),
      }),
  };

  /* -------------------------------------------------------- receipt files -- */

  const receiptFs = f.defaultReceiptFs(
    deps.uid === undefined ? {} : { uid: deps.uid },
  );
  const receiptPath = (p = plan) => join(slotDir, `d08-proof-${p.runId}.json`);
  const selectionPath = join(slotDir, `d08-selection-${plan.runId}.json`);

  /** Missing file inside a positively private owned directory means none. */
  const readReceipt = async () => {
    const path = receiptPath();
    let body;
    try {
      body = receiptFs.readText(path);
    } catch (error) {
      if (error?.reason === 'receipt-missing') return null;
      if (error?.reason === 'receipt-dir') {
        let code;
        try {
          lstat(slotDir);
        } catch (e) {
          code = e?.code;
        }
        // Only an absent slot directory under a present session root is none.
        if (code === 'ENOENT') {
          lstat(sessionRoot);
          return null;
        }
      }
      throw error;
    }
    let receipt;
    try {
      receipt = JSON.parse(body);
    } catch {
      throw new Error('receipt-corrupt');
    }
    if (serializeReceipt(receipt) !== body) throw new Error('receipt-corrupt');
    for (const k of [
      'runId',
      'sourceSha',
      'slotId',
      'namespaceUid',
      'checkoutPath',
    ])
      if (receipt[k] !== plan[k]) throw new Error('receipt-scope');
    return receipt;
  };

  /** Fixed derived selection file: exclusive 0600, fsync, parse readback. */
  const writeSelection = async (selection) => {
    try {
      const keys = ['version', 'slotId', 'alphaAccountId', 'betaAccountId'];
      if (
        !isObj(selection) ||
        Object.keys(selection).length !== keys.length ||
        !keys.every((k) => Object.hasOwn(selection, k)) ||
        selection.version !== 1 ||
        selection.slotId !== plan.slotId
      )
        return { ok: false, reason: 'selection-invalid' };
      const receipt = await readReceipt();
      if (
        receipt === null ||
        !isObj(receipt.users) ||
        receipt.users.A?.id !== selection.alphaAccountId ||
        receipt.users.B?.id !== selection.betaAccountId
      )
        return { ok: false, reason: 'selection-receipt-mismatch' };
      const body = `${JSON.stringify({
        version: 1,
        slotId: plan.slotId,
        alphaAccountId: selection.alphaAccountId,
        betaAccountId: selection.betaAccountId,
      })}\n`;
      parseD08Selection(Buffer.from(body, 'utf8'), plan.slotId);
      receiptFs.createExclusive(selectionPath, body);
      const back = receiptFs.readText(selectionPath);
      const parsed = parseD08Selection(Buffer.from(back, 'utf8'), plan.slotId);
      if (
        back !== body ||
        parsed.alphaAccountId !== selection.alphaAccountId ||
        parsed.betaAccountId !== selection.betaAccountId
      )
        return { ok: false, reason: 'selection-readback' };
      return { ok: true, path: selectionPath };
    } catch {
      return { ok: false, reason: 'selection-write' };
    }
  };

  /* ------------------------------------------- owned CLI, park, watcher -- */

  const cliPath = join(checkout, CLI_RELATIVE);
  const cliEnv = () => ({
    ...scrubD08Env(deps.env ?? process.env),
    OFFSCREEN_DEV_WORKTREE_REGISTRY: registryRoot,
  });
  const execPath = deps.execPath ?? process.execPath;
  const isBusy = (e) =>
    e?.id === 'slot-operation-busy' ||
    /slot-operation-busy/.test(String(e?.message ?? ''));
  const ownerKey = (o) =>
    JSON.stringify({
      slotId: o?.slotId,
      namespace: o?.namespace,
      worktreePath: o?.worktreePath,
      cluster: o?.cluster,
      ports: o?.ports,
    });
  const refuseR = (reason) => ({ ok: false, reason });

  /** One fixed owned child (launcher or stop). Never signals foreign PIDs. */
  const startChild = (argv) => {
    const child = spawn(execPath, argv, {
      cwd: checkout,
      env: cliEnv(),
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const h = {
      child,
      pid: child.pid,
      ticks: null,
      exited: false,
      code: null,
      signal: null,
      failed: false,
      drained: 0,
    };
    child.once?.('exit', (code, signal) => {
      h.exited = true;
      h.code = code;
      h.signal = signal;
    });
    child.once?.('error', () => {
      h.failed = true;
      h.exited = true;
    });
    for (const stream of [child.stdout, child.stderr])
      stream?.on?.('data', (chunk) => {
        // Bounded private drain; contents are never retained or logged.
        h.drained = Math.min(OUTPUT_DRAIN_MAX, h.drained + (chunk?.length ?? 0));
      });
    h.ticks = Number.isInteger(h.pid) ? f.readProcessStartTicks(h.pid) : null;
    if (typeof h.ticks !== 'string') {
      // Identity cannot be captured: signal only the exact handle we spawned.
      try {
        child.kill('SIGTERM');
      } catch {
        /* already gone */
      }
      throw new Error('launcher-identity-unknown');
    }
    return h;
  };
  const waitExit = async (h, deadlineAt) => {
    while (!h.exited) {
      const left = remaining(deadlineAt);
      if (!(left > 0)) return false;
      await sleep(Math.min(STARTUP_POLL_MS, left));
    }
    return true;
  };
  /** Exact launcher SIGTERM; refuses a stale/reused/unknown PID. */
  const signalLauncher = (h) => {
    if (h.exited || h.child.exitCode != null) throw new Error('launcher-gone');
    const own = f.observeProcessIncarnation({
      pid: h.pid,
      processStartTicks: h.ticks,
    });
    if (own?.state !== 'owned') throw new Error('launcher-identity-stale');
    h.child.kill('SIGTERM');
  };

  let launcher = null;
  let stopTicket = null; // single outstanding C7 ticket state

  /** Fresh registry/owner/session reads under one deadline (no lock needed). */
  const readFresh = (deadlineAt) => {
    const registry = scopeIo.readRegistry(registryRoot, deadlineAt);
    const owner = scopeIo.lookupEnvironment(registry, plan.slotId);
    if (
      !isObj(owner) ||
      owner.slotId !== plan.slotId ||
      owner.worktreePath !== plan.checkoutPath ||
      owner.namespace !== `offscreen-dev-${plan.slotId.slice(4)}`
    )
      return refuseR('owner-mismatch');
    const read = scopeIo.readSession(sessionRoot, plan.slotId, deadlineAt);
    if (!isObj(read) || read.state !== 'present' || !isObj(read.session))
      return refuseR(read?.state === 'missing' ? 'session-missing' : 'session-unavailable');
    return { ok: true, owner, session: read.session, pending: read.pending === true };
  };

  /** Positive same-launch observation of the owned launcher. */
  const observeLaunch = (h, selected, baseKey, deadlineAt) => {
    const cur = readFresh(deadlineAt);
    if (!cur.ok) return { state: 'unknown', reason: cur.reason };
    if (baseKey.v !== null && ownerKey(cur.owner) !== baseKey.v)
      return { state: 'changed', reason: 'owner-changed' };
    baseKey.v = ownerKey(cur.owner);
    const own = scopeIo.observeOwnership(
      { owner: cur.owner, session: cur.session },
      deadlineAt,
    );
    if (own?.state === 'conflict') return { state: 'changed', reason: 'ownership-conflict' };
    if (own?.state !== 'active') return { state: 'unknown', reason: 'not-active' };
    if (
      own.tilt?.state !== 'owned' ||
      own.tilt.pid !== h.pid ||
      String(own.tilt.processStartTicks) !== h.ticks
    )
      return { state: 'changed', reason: 'tilt-not-launcher' };
    const fx = cur.session.d08Fixture;
    return {
      state: 'ok',
      owner: cur.owner,
      session: cur.session,
      own,
      fixture: fx ?? null,
      forwardOwned: own.forward?.state === 'owned',
    };
  };

  /**
   * C1 partial: layout partial, every marked role carries the exact fixture
   * launch, exactly one desired-one role ready. Never inferred from a timeout.
   */
  const classifyPartial = (obs, deadlineAt) => {
    const inv = scopeIo.readInventory(
      { slotId: obs.owner.slotId, namespace: obs.owner.namespace },
      deadlineAt,
    );
    const layout = f.inspectD08Layout(
      { slotId: obs.owner.slotId, namespace: obs.owner.namespace },
      inv,
      plan.namespaceUid,
    );
    if (!isObj(layout) || layout.ok !== true) return { kind: 'unknown' };
    const launchId = obs.fixture?.launchId;
    if (typeof launchId !== 'string') return { kind: 'unknown' };
    const roles = Object.values(layout.roles ?? {});
    for (const r of roles)
      if (r?.launchId != null && r.launchId !== launchId)
        return { kind: 'foreign' };
    const enabled = roles.filter((r) => r?.desired === 1);
    const ready = enabled.filter((r) => r?.ready === true);
    if (layout.state === 'selected' && ready.length === 2) return { kind: 'ready' };
    if (layout.state === 'partial' && ready.length === 1) return { kind: 'partial' };
    return { kind: 'unknown' };
  };

  /**
   * Poll until a positive observation. `watch` additionally classifies partial
   * state. Lock is only ever try-acquired for observation and released at once;
   * busy means the launcher still holds it (retry, never steal).
   */
  const awaitLaunch = async (h, { selected, watch }) => {
    const startedAt = now();
    const deadlineAt = startedAt + STARTUP_MAX_MS;
    const baseKey = { v: null };
    while (true) {
      if (h.exited) return refuseR('launcher-exited');
      const left = remaining(deadlineAt);
      if (!(left > 0)) return refuseR('startup-timeout');
      const dl = now() + Math.min(60_000, left);
      let lock = null;
      try {
        if (!watch) {
          try {
            lock = f.acquireSlotOperationLock({
              registryRoot,
              slotId: plan.slotId,
              tryOnly: true,
            });
          } catch (e) {
            if (!isBusy(e)) return refuseR('lock-error');
          }
        }
        if (watch || lock) {
          const obs = observeLaunch(h, selected, baseKey, dl);
          if (obs.state === 'changed') return refuseR(obs.reason);
          if (obs.state === 'ok') {
            const fx = obs.fixture;
            if (watch) {
              if (fx?.phase === 'pending' || fx?.phase === 'active') {
                const c = classifyPartial(obs, dl);
                if (c.kind === 'foreign') return refuseR('foreign-launch');
                if (c.kind === 'partial') return { ok: true, observed: 'partial' };
                if (c.kind === 'ready') return { ok: true, observed: 'ready' };
              }
            } else if (obs.forwardOwned) {
              if (!selected && (fx == null || fx.phase === 'disabled'))
                return { ok: true, observed: 'ordinary' };
              if (selected && fx?.phase === 'active') {
                const ready = scopeIo.observeReady(
                  { owner: obs.owner, session: obs.session },
                  dl,
                );
                if (ready?.ok === true) return { ok: true, observed: 'ready' };
              }
            }
          }
        }
      } catch (e) {
        if (!/deadline/.test(String(e?.message))) return refuseR('observe-failed');
      } finally {
        try {
          lock?.release?.();
        } catch {
          /* released */
        }
      }
      await sleep(Math.min(STARTUP_POLL_MS, Math.max(0, remaining(deadlineAt))));
    }
  };

  const runStop = async () => {
    const h = startChild([cliPath, 'stop', '--instance', plan.slotId]);
    const deadlineAt = now() + STOP_CAP_MS;
    const exited = await waitExit(h, deadlineAt);
    if (!exited) return { ok: false, reason: 'stop-timeout' };
    const good = !h.failed && h.code === 0 && h.signal === null;
    if (launcher?.exited) launcher = null;
    return good ? { ok: true } : { ok: false, reason: 'stop-failed' };
  };

  const runCli = async (req) => {
    if (!isObj(req) || (req.action !== 'up' && req.action !== 'stop'))
      throw new Error('command-refused');
    if (req.action === 'stop') return runStop();
    const selected = req.selected === true;
    if (req.partialRollout === true && !selected)
      throw new Error('command-refused');
    if (launcher && !launcher.exited) throw new Error('launcher-outstanding');
    const argv = [cliPath, '--instance', plan.slotId];
    if (selected) argv.push('--d08-fixture-file', selectionPath);
    const h = startChild(argv);
    launcher = h;
    if (req.partialRollout !== true) {
      const r = await awaitLaunch(h, { selected, watch: false });
      return r.ok ? { ...r, pid: h.pid, ticks: h.ticks } : r;
    }
    // Partial watcher: reads only while the launcher owns the slot lock.
    const w = await awaitLaunch(h, { selected: true, watch: true });
    if (!w.ok) return w;
    if (w.observed === 'partial') {
      try {
        signalLauncher(h);
      } catch (e) {
        return refuseR(e.message);
      }
      const exited = await waitExit(h, now() + STOP_CAP_MS);
      if (!exited) return refuseR('launcher-exit-timeout');
      launcher = null;
      return { ok: true, observed: 'partial' };
    }
    // Fully ready first: normal owner stop, never counted as partial.
    const s = await runStop();
    if (!s.ok) return refuseR(s.reason);
    if (!(await waitExit(h, now() + STOP_CAP_MS))) return refuseR('launcher-exit-timeout');
    launcher = null;
    return { ok: true, observed: 'ready' };
  };

  /** Positive park verification: fresh reads, no cached record. */
  const parkProof = (deadlineAt, expected = null) =>
    bounded(deadlineAt, () => {
      const cur = readFresh(deadlineAt);
      if (!cur.ok) return cur;
      if (expected !== null && ownerKey(cur.owner) !== expected.ownerKey)
        return refuseR('owner-changed');
      const own = scopeIo.observeOwnership(
        { owner: cur.owner, session: cur.session },
        deadlineAt,
      );
      if (own?.state !== 'parked' || own.processesStopped !== true)
        return refuseR('not-parked');
      const fx = cur.session.d08Fixture;
      if (fx != null && fx.phase !== 'disabled') return refuseR('fixture-not-inert');
      if (
        expected?.launchId != null &&
        fx != null &&
        fx.launchId !== expected.launchId
      )
        return refuseR('launch-changed');
      const ports = f.observeOwnedLoopbackPortsSync(cur.owner.ports, (port) =>
        f.probeLoopbackPortOccupiedSync(port, spawnSync),
      );
      if (ports !== false) return refuseR('ports-not-free');
      const ownerRef = { slotId: cur.owner.slotId, namespace: cur.owner.namespace };
      const inv = scopeIo.readInventory(ownerRef, deadlineAt);
      const cls = f.classifyD08Inventory(ownerRef, inv, null);
      if (
        cls?.ok !== true ||
        cls.quiescent !== true ||
        (cls.state !== 'disabled' && cls.state !== 'absent') ||
        (cls.namespaceUid != null && cls.namespaceUid !== plan.namespaceUid)
      )
        return refuseR('zero-not-proved');
      return {
        ok: true,
        ownerKey: ownerKey(cur.owner),
        launchId: fx?.launchId ?? null,
      };
    });
  const observeParked = async () => {
    try {
      const r = parkProof(now() + PARK_READ_CAP_MS);
      return r.ok ? { ok: true } : r;
    } catch {
      return refuseR('park-unobserved');
    }
  };

  /** Partial verdict: parked disabled verified, partial only if observed. */
  const partialRollout = async (r) => {
    const p = await observeParked();
    const parkedDisabled = p.ok === true;
    return {
      parkedDisabled,
      observedPartial:
        parkedDisabled && isObj(r) && r.ok === true && r.observed === 'partial',
    };
  };

  /**
   * Lock acquisition for the runner: plain try-only, except while the own
   * launched CLI is still starting (it holds the slot lock) where busy retries
   * are bounded and stop as soon as the launcher exits.
   */
  const acquireLock = () => {
    const once = () =>
      f.acquireSlotOperationLock({
        registryRoot,
        slotId: plan.slotId,
        tryOnly: true,
      });
    if (launcher === null || launcher.exited) return once();
    return (async () => {
      const deadlineAt = now() + STARTUP_MAX_MS;
      while (true) {
        try {
          return once();
        } catch (e) {
          if (!isBusy(e) || launcher === null || launcher.exited) throw e;
          if (!(remaining(deadlineAt) > 0)) throw e;
          await sleep(Math.min(STARTUP_POLL_MS, remaining(deadlineAt)));
        }
      }
    })();
  };

  /* ----------------------------------------- C7 staged owner stop (T02) -- */

  const tickets = new WeakMap();
  /**
   * Stage 1: release the original lock, initiate the owner CLI stop with its
   * own 180s bound, return an opaque single-use ticket. No wait, no reacquire.
   */
  const startStopOwner = (input) => {
    if (
      !isObj(input) ||
      stopTicket !== null ||
      !isObj(input.uncertainReceipt) ||
      typeof input.operationId !== 'string' ||
      !input.originalLock ||
      input.originalLock.isHeld?.() !== true ||
      input.originalLock.slotId !== plan.slotId ||
      input.originalLock.registryRoot !== resolve(registryRoot) ||
      !Number.isFinite(input.deadlineAt) ||
      !(remaining(input.deadlineAt) > 0)
    )
      throw new Error('shutdown-start-refused');
    input.originalLock.release();
    if (input.originalLock.isHeld?.() === true)
      throw new Error('shutdown-lock-not-released');
    const stopDeadlineAt = now() + STOP_CAP_MS;
    const h = startChild([cliPath, 'stop', '--instance', plan.slotId]);
    const ticket = Object.freeze({});
    stopTicket = ticket;
    tickets.set(ticket, {
      h,
      stopDeadlineAt,
      used: false,
      originalScope: input.originalScope,
      receiptBytes: serializeReceipt(input.uncertainReceipt),
      operationId: input.operationId,
      originalLock: input.originalLock,
      ownerKey: ownerKey(input.originalScope?.owner),
      launchId: input.originalScope?.session?.d08Fixture?.launchId ?? null,
    });
    return ticket;
  };
  /** Stage 2: only after host transport finish; reacquire a NEW lock. */
  const completeShutdown = async (input) => {
    const fail = (reason) => ({ ok: false, reason });
    const st = isObj(input) ? tickets.get(input.ticket) : undefined;
    if (!st || st.used || input.ticket !== stopTicket) return fail('ticket-invalid');
    st.used = true;
    let replacement = null;
    try {
      if (
        input.transportSettled !== true ||
        input.originalScope !== st.originalScope ||
        !isObj(input.uncertainReceipt) ||
        serializeReceipt(input.uncertainReceipt) !== st.receiptBytes
      )
        return fail('ticket-binding');
      if (!(await waitExit(st.h, st.stopDeadlineAt))) return fail('stop-timeout');
      if (st.h.failed || st.h.code !== 0 || st.h.signal !== null)
        return fail('stop-failed');
      while (!replacement) {
        if (!(remaining(st.stopDeadlineAt) > 0)) return fail('reacquire-timeout');
        try {
          replacement = f.acquireSlotOperationLock({
            registryRoot,
            slotId: plan.slotId,
            tryOnly: true,
          });
        } catch (e) {
          if (!isBusy(e)) return fail('reacquire-failed');
          await sleep(Math.min(STARTUP_POLL_MS, Math.max(0, remaining(st.stopDeadlineAt))));
        }
      }
      if (
        replacement === st.originalLock ||
        replacement.isHeld?.() !== true ||
        replacement.slotId !== st.originalLock.slotId ||
        replacement.registryRoot !== st.originalLock.registryRoot
      )
        return fail('replacement-lock-invalid');
      const park = parkProof(st.stopDeadlineAt, {
        ownerKey: st.ownerKey,
        launchId: st.launchId,
      });
      if (!park.ok) return fail(park.reason);
      const disk = await readReceipt();
      if (disk === null || serializeReceipt(disk) !== st.receiptBytes)
        return fail('receipt-changed');
      const ev = await shutdownEvidence(st);
      if (ev?.borrowerSettled !== true || ev?.drainOrder !== true)
        return fail('drain-unproved');
      assertLive(st.stopDeadlineAt);
      const lock = replacement;
      replacement = null;
      return {
        ok: true,
        lock,
        proof: {
          borrowerSettled: true,
          drainOrder: true,
          parkedDisabled: true,
          sameOwner: true,
        },
        deadlineAt: st.stopDeadlineAt,
      };
    } catch {
      return fail('shutdown-incomplete');
    } finally {
      try {
        replacement?.release?.();
      } catch {
        /* released */
      }
    }
  };

  /* ------------------------------ T03: HTTP, browser, faults, drain log -- */

  const text8 = (v) => typeof v === 'string' && Buffer.byteLength(v) <= HEADER_CAP;
  /** Exact selected loopback origin from the fresh owner record, or null. */
  const loopbackOrigin = () => {
    const cur = readFresh(now() + DEFAULT_COMMAND_CAP_MS);
    const port = cur.ok ? cur.owner?.ports?.game : undefined;
    return Number.isSafeInteger(port) && port > 0 && port < 65536
      ? { origin: `http://127.0.0.1:${port}`, port }
      : null;
  };
  const safeHeader = (v) => typeof v === 'string' && /^[\x20-\x7e]+$/.test(v);
  /** fetch limited to the exact loopback origin; no other URL. */
  const loopbackFetch = (url, init = {}) => {
    const o = loopbackOrigin();
    let u;
    try {
      u = new URL(String(url));
    } catch {
      throw new Error('fetch-refused');
    }
    if (!o || u.origin !== o.origin) throw new Error('fetch-refused');
    return doFetch(u.href, init);
  };
  let chromiumLoader = deps.chromium
    ? async () => deps.chromium
    : async () => (await import('playwright')).chromium;
  const guardedChromium = {
    launch: async (...a) => {
      const o = loopbackOrigin();
      if (!o) throw new Error('browser-refused');
      const browser = await (await chromiumLoader()).launch(...a);
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (...c) => {
        const ctx = await newContext(...c);
        // Registered first = lowest priority: anything non-loopback aborts.
        await ctx.route?.('**/*', (route) =>
          route.request().url().startsWith(`${o.origin}/`) ||
          route.request().url().startsWith('data:') ||
          route.request().url() === 'about:blank'
            ? route.continue()
            : route.abort(),
        );
        return ctx;
      };
      return browser;
    },
  };

  /** Fixed raw Node HTTP matrix; closed C4 observation or static refusal. */
  const rawWebContrast = async (caseId, { cookie = null, tag = null } = {}) => {
    const bad = (reason) => ({ ok: false, reason });
    if (!RAW_CASES.includes(caseId)) return bad('case-unknown');
    const o = loopbackOrigin();
    if (!o) return bad('origin');
    if (cookie !== null && !safeHeader(cookie)) return bad('cookie');
    if (tag !== null && !safeHeader(tag)) return bad('tag');
    const [method, path] = RAW_PATHS[caseId];
    const h = ['x-offscreen-web-protocol', '1', 'origin', o.origin, 'connection', 'close'];
    const times = (n, k, v) => {
      for (let i = 0; i < n; i++) h.push(k, v);
    };
    if (cookie !== null) times(caseId === 'duplicate-cookie' ? 2 : 1, 'cookie', cookie);
    if (tag !== null) times(caseId === 'duplicate-owner' ? 2 : 1, 'x-offscreen-owner', tag);
    if (caseId === 'identity-header') h.push('x-offscreen-account', 'd08-raw-contrast');
    if (caseId === 'conditional') h.push('if-none-match', '*');
    if (method === 'POST') h.push('content-length', '0');
    const budget = PROBE_CAP_MS;
    return new Promise((resolveP) => {
      let done = false;
      const finish = (r) => {
        if (!done) {
          done = true;
          resolveP(r);
        }
      };
      let req;
      try {
        req = httpRequest({
          host: '127.0.0.1',
          port: o.port,
          method,
          path,
          headers: h,
          timeout: budget,
        });
      } catch {
        return finish(bad('request'));
      }
      req.on('timeout', () => {
        req.destroy();
        finish(bad('timeout'));
      });
      req.on('error', () => finish(bad('transport')));
      req.on('response', (res) => {
        const chunks = [];
        let total = 0;
        res.on('data', (c) => {
          total += c.length;
          if (total > RAW_BODY_CAP) {
            res.destroy();
            return finish(bad('oversize'));
          }
          chunks.push(Buffer.from(c));
        });
        res.on('error', () => finish(bad('transport')));
        res.on('end', () => {
          try {
            const buf = Buffer.concat(chunks);
            const body = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf);
            const hd = res.headers;
            const raw = res.rawHeaders ?? [];
            const names = raw.filter((_, i) => i % 2 === 0).map((n) => n.toLowerCase());
            const one = (k) => (typeof hd[k] === 'string' ? hd[k] : null);
            const marker = one('x-offscreen-web-protocol');
            const tg = one('x-offscreen-owner');
            const ct = one('content-type');
            if (![marker, tg, ct].every((v) => v === null || text8(v))) return finish(bad('header-bound'));
            const obs = {
              status: res.statusCode,
              marker,
              tag: tg,
              contentType: ct,
              setCookieCount: names.filter((n) => n === 'set-cookie').length,
              hasLocation: names.includes('location'),
              hasETag: names.includes('etag'),
              hasLastModified: names.includes('last-modified'),
              redirected: false,
              bytes: buf.length,
              text: body,
            };
            finish(normalizeObservation(obs) ? { ok: true, observation: obs } : bad('shape'));
          } catch {
            finish(bad('decode'));
          }
        });
      });
      req.end();
    });
  };

  const proofIo = Object.freeze({
    fetch: loopbackFetch,
    chromium: guardedChromium,
    rawWebContrast,
  });

  /** Bounded authenticated loopback request: closed observation or null. */
  const probe = async (route, cookie, tag, capMs, signal) => {
    const o = loopbackOrigin();
    if (!o || !safeHeader(cookie)) return null;
    const headers = { 'x-offscreen-web-protocol': '1', origin: o.origin, cookie };
    if (tag) headers['x-offscreen-owner'] = tag;
    const sigs = [AbortSignal.timeout(Math.max(1, Math.floor(capMs)))];
    if (signal) sigs.push(signal);
    try {
      const r = await loopbackFetch(`${o.origin}${WEB_ROUTES[route]}`, {
        method: 'GET',
        headers,
        redirect: 'manual',
        signal: AbortSignal.any(sigs),
      });
      return await observeResponse(r);
    } catch {
      return null;
    }
  };

  let a2Tag = null; // in memory only
  const receiptA = async () => (await readReceipt())?.users?.A?.id;
  /** Actual A2 tag from the real current `me`; never synthesized. */
  const acquireA2Tag = async (cookie) => {
    const id = await receiptA();
    const obs = await probe('me', cookie, null, PROBE_CAP_MS);
    if (!classifyMe(obs, id)) return { ok: false };
    a2Tag = obs.tag;
    return { ok: true };
  };
  const probeA2 = async (_scope, cookie) => {
    if (a2Tag === null && !(await acquireA2Tag(cookie)).ok) return false;
    const obs = await probe('alpha', cookie, a2Tag, PROBE_CAP_MS);
    return classifyOk(obs, a2Tag, ALPHA_BODY);
  };

  const cap = (handle, own) => Math.min(own, handle.remainingMs());
  /** Original borrower request: asynchronous, never awaited before blocked. */
  const startOriginal = (handle, cookie) => {
    const ac = new AbortController();
    const st = { settled: false, obs: null, ac };
    st.promise = probe('alpha', cookie, a2Tag, cap(handle, ORIGINAL_CAP_MS), ac.signal).then(
      (o) => {
        st.obs = o;
        st.settled = true;
        st.onSettle?.();
        return o;
      },
    );
    return st;
  };
  const deadlineSleep = (handle, ms) => sleep(Math.min(ms, handle.remainingMs()));

  const faults = {
    /** Ordinary borrower fault: observe, 429, 503 after lane deadline, 429, terminate, release. */
    borrower: async (handle, { cookie }) => {
      if (a2Tag === null || !handle || handle.remainingMs() <= 0) throw new Error('fault-refused');
      let orig = null;
      let observed = false;
      let terminated = false;
      let released = false;
      let failure = null;
      try {
        orig = startOriginal(handle, cookie);
        if ((await handle.observe())?.type !== 'blocked') throw new Error('not-blocked');
        observed = true;
        const busy = (o) => classifyRefusal(o, 429, 'web_rate_limited');
        if (!busy(await probe('alpha', cookie, a2Tag, cap(handle, PROBE_CAP_MS)))) throw new Error('no-429');
        const first = await orig.promise;
        if (!classifyRefusal(first, 503, 'web_unavailable')) throw new Error('no-503');
        if (!busy(await probe('alpha', cookie, a2Tag, cap(handle, PROBE_CAP_MS)))) throw new Error('no-second-429');
      } catch (e) {
        failure = e;
      }
      try {
        if (observed) {
          if ((await handle.terminate())?.type !== 'terminated') failure ??= new Error('no-terminate');
          else terminated = true;
          if (terminated) {
            if ((await handle.release())?.type !== 'released') failure ??= new Error('no-release');
            else released = true;
          }
        }
      } catch (e) {
        failure ??= e;
      }
      orig?.ac.abort();
      if (failure || !released) throw failure ?? new Error('fault-uncertain');
      return { kind: 'released' };
    },

    /** Shutdown stage 1: transport only; never awaits park/reacquire/later log. */
    shutdown: async (handle, { cookie, scope }) => {
      const target = scope?.apiTarget;
      if (a2Tag === null || !isObj(target) || handle.remainingMs() <= 0)
        throw new Error('fault-refused');
      let follower = null;
      let orig = null;
      try {
        follower = startFollower(target, handle.deadlineAt);
        orig = startOriginal(handle, cookie);
        orig.onSettle = () => follower.events.push({ k: 'http-settled' });
        if ((await handle.observe())?.type !== 'blocked') throw new Error('not-blocked');
        const busy = await probe('alpha', cookie, a2Tag, cap(handle, PROBE_CAP_MS));
        if (!classifyRefusal(busy, 429, 'web_rate_limited')) throw new Error('not-busy');
        const ticket = handle.startStopOwner();
        const st = tickets.get(ticket);
        if (!st) throw new Error('no-ticket');
        st.follower = follower;
        while (!follower.hasDrainStart()) {
          if (follower.ended || !(handle.remainingMs() > 0)) throw new Error('no-drain-start');
          await deadlineSleep(handle, 50);
        }
        if ((await handle.terminate())?.type !== 'terminated') throw new Error('no-terminate');
        follower.borrowerGone = true;
        if ((await handle.release())?.type !== 'released') throw new Error('no-release');
        return { kind: 'shutdown-transport', ticket };
      } catch (e) {
        follower?.stop();
        orig?.ac.abort();
        throw e;
      }
    },
  };

  /** Bounded original-Pod log follower: static events only, in order. */
  const startFollower = (target, deadlineAt) => {
    const ns = target.namespace;
    if (!NODE_NAME.test(String(ns)) || !NODE_NAME.test(String(target.podName)))
      throw new Error('follower-target');
    const ident = text(
      run(
        'kubectl',
        ['--context', KUBE_CONTEXT, '-n', ns, 'get', 'pod', target.podName, '-o',
          'jsonpath={.metadata.uid} {.status.containerStatuses[0].restartCount}'],
        { deadlineAt },
      ),
    ).trim();
    if (ident !== `${target.podUid} ${target.restartCount}`) throw new Error('follower-identity');
    const since = new Date().toISOString();
    const child = spawn(
      'kubectl',
      ['--context', KUBE_CONTEXT, '-n', ns, 'logs', '-f', target.podName, '-c', 'api', `--since-time=${since}`],
      { shell: false, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const fl = {
      events: [],
      ended: false,
      borrowerGone: false,
      child,
      hasDrainStart: () => fl.events.some((e) => e.k === 'drain_started' && e.occupied === true),
      stop: () => {
        try {
          child.kill?.('SIGTERM');
        } catch {
          /* gone */
        }
      },
    };
    let buf = '';
    child.stdout?.on?.('data', (c) => {
      buf += String(c);
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        const m = /api\.d08\.(drain_started|drain_settled|database_close_begin)\b/.exec(line);
        if (!m || fl.events.length >= LOG_LINE_CAP / 40 + LOG_MAX_EVENTS) continue;
        fl.events.push({
          k: m[1],
          occupied: m[1] === 'drain_started' ? /occupied["=: ]+(yes|true)\b/.test(line) : undefined,
        });
      }
      if (buf.length > LOG_LINE_CAP) buf = '';
    });
    const end = () => {
      fl.ended = true;
    };
    child.once?.('exit', end);
    child.once?.('error', end);
    return fl;
  };

  /**
   * REAL default drain evidence: ordered actual drain_started occupied=yes ->
   * drain_settled -> database_close_begin, original HTTP settled before close,
   * borrower positively gone (terminated+released), transport settled (ticket
   * stage 2 precondition). Never inferred from Pod disappearance.
   */
  const shutdownEvidence = async (st) => {
    if (deps.shutdownEvidence) return deps.shutdownEvidence(st);
    const fl = st.follower;
    if (!fl) return {};
    const closed = () => fl.events.some((e) => e.k === 'database_close_begin');
    while (!closed() && !fl.ended && remaining(st.stopDeadlineAt) > 0)
      await sleep(Math.min(50, Math.max(1, remaining(st.stopDeadlineAt))));
    const ix = (pred) => fl.events.findIndex(pred);
    const a = ix((e) => e.k === 'drain_started' && e.occupied === true);
    const b = ix((e) => e.k === 'drain_settled');
    const c = ix((e) => e.k === 'database_close_begin');
    const hh = ix((e) => e.k === 'http-settled');
    const order = a >= 0 && b > a && c > b;
    return {
      drainOrder: order,
      borrowerSettled: order && fl.borrowerGone === true && hh >= 0 && hh < c,
    };
  };

  /** Ordinary restart checks (C7); every check is actual, none inferred. */
  const ordinaryChecks = async (scope, { cookie, serviceHttp } = {}) => {
    try {
      if (!scope || scope.ok === false || scope.mode !== 'ordinary-disabled') return { ok: false };
      if (typeof serviceHttp !== 'function' || a2Tag === null) return { ok: false };
      const id = await receiptA();
      const o = loopbackOrigin();
      if (!o) return { ok: false };
      const web = await probe('alpha', cookie, a2Tag, PROBE_CAP_MS);
      if (web === null || (web.status === 200 && web.marked === true)) return { ok: false };
      const d = await serviceHttp({ route: 'alpha', method: 'GET', cookie, tag: null, origin: null, body: null, unmarked: false });
      const direct = isObj(d) && d.ok === true ? normalizeObservation(d.result) : null;
      if (!classifyRefusal(direct, 404, 'web_not_found')) return { ok: false };
      const page = await loopbackFetch(`${o.origin}/d08-fixture`, {
        method: 'GET',
        headers: { cookie },
        redirect: 'manual',
        signal: AbortSignal.timeout(PROBE_CAP_MS),
      });
      const body = (await page.text()).slice(0, 262144);
      if (body.includes(DEFAULT_CANARY.A) || body.includes(DEFAULT_CANARY.B)) return { ok: false };
      const me = await probe('me', cookie, null, PROBE_CAP_MS);
      if (!classifyMe(me, id) || me.tag !== a2Tag) return { ok: false };
      // Known legacy family path from the D08 contract (web joint.test legacy
      // case): guarded GET /api/me, forwarded unchanged, retained A2 cookie.
      const legacy = await loopbackFetch(`${o.origin}${deps.legacyPath ?? '/api/me'}`, {
        method: 'GET',
        headers: { cookie },
        redirect: 'manual',
        signal: AbortSignal.timeout(PROBE_CAP_MS),
      });
      let who = null;
      try {
        who = JSON.parse((await legacy.text()).slice(0, 4096))?.id;
      } catch {
        who = null;
      }
      return { ok: legacy.status === 200 && typeof id === 'string' && who === id };
    } catch {
      return { ok: false };
    }
  };

  /** Close only own handles; never signal an owned launcher on uncertainty. */
  const closeAll = async () => {
    tickets.get(stopTicket)?.follower?.stop();
    for (const h of [launcher, stopTicket ? tickets.get(stopTicket)?.h : null])
      for (const s of [h?.child?.stdout, h?.child?.stderr])
        try {
          s?.destroy?.();
        } catch {
          /* best effort */
        }
  };

  return {
    now,
    checkout,
    registryRoot,
    sessionRoot,
    acquireLock,
    runCli,
    observeParked,
    partialRollout,
    startStopOwner,
    completeShutdown,
    closeAll,
    proofIo,
    faults,
    probeA2,
    acquireA2Tag,
    ordinaryChecks,
    receiptPath,
    receiptFs,
    readReceipt,
    writeSelection,
    prepareHelper,
    scopeIo,
    fixtureIo,
  };
}
