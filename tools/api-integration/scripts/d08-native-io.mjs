/* global process */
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
import { spawnSync as realSpawnSync } from 'node:child_process';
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
import { readD08Inventory } from '../../dev-environments/src/application/d08-zero-barrier.mjs';
import {
  DEV_RUNTIME_FRESHNESS_ROLES,
  parseRemoteRuntimeObservation,
  readinessFromRemoteObservation,
  resolveDevImageConfigIds,
} from '../../dev-environments/src/application/dev-status.mjs';
import {
  parseD08Selection,
  readD08Handoff,
} from '../../dev-environments/src/domain/d08-fixture.mjs';
import {
  environmentSessionRoot,
  observeV2SessionOwnership,
  readEnvironmentSessionState,
} from '../../dev-environments/src/domain/dev-environment-session.mjs';
import { observeProcessIncarnation } from '../../dev-environments/src/domain/dev-process-identity.mjs';
import {
  acquireSlotOperationLock,
  liveDevRegistryRoot,
  lookupEnvironment,
  readExistingRegistryV2,
} from '../../dev-environments/src/domain/dev-worktree-registry.mjs';
import { deriveDevSqlTenant } from '../../dev-environments/src/rendering/dev-sql-tenant-contract.mjs';
import { evaluateDevLoadedRuntimeReadiness } from '../../dev-environments/runtime/generation.mjs';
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

  return {
    now,
    checkout,
    registryRoot,
    sessionRoot,
    acquireLock: () =>
      f.acquireSlotOperationLock({
        registryRoot,
        slotId: plan.slotId,
        tryOnly: true,
      }),
    receiptPath,
    receiptFs,
    readReceipt,
    writeSelection,
    prepareHelper,
    scopeIo,
    fixtureIo,
  };
}
