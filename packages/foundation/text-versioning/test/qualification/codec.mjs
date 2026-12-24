// STOR-Q1 / WVW-10 G03, codec portion only. Opt-in: nothing runs without --smoke or --full, and
// the package's test scripts does not match this directory. Needs the built package (dist/) and
// Node built-ins only. Prints one JSON report on stdout; progress goes to stderr.
//
//   node test/qualification/codec.mjs --smoke   small sizes, 8 outstanding, no latency verdict
//   node test/qualification/codec.mjs --full    8 MiB, 8/16/64 outstanding, p99 verdict
//   node test/qualification/codec.mjs --preflight   would --full be allowed here? Runs nothing
//
// --full runs only inside a cgroup that caps this whole process tree (memory.max of 6 GiB or
// less, memory.swap.max 0), with that much memory available plus 1 GiB. A V8 heap flag does not
// bound Buffers or native codec state. Where a systemd session exists:
//   sudo systemd-run --scope --uid="$USER" -p MemoryMax=4G -p MemorySwapMax=0 -p OOMPolicy=continue \
//     -- "$(command -v node)" <path>/codec.mjs --full > codec-full.json
// Under WSL the cap does not show Windows host pressure: check the host has that much free.
//
// Every scenario runs in its own child process so that peak RSS (VmHWM) belongs to that scenario
// alone. Inputs are generated once by a separate preparation process, so measured processes hold
// only what a caller would hold. There is no RSS threshold: the numbers are for a capacity decision.
//
// Exit: 0 all assertions pass, 1 an assertion failed, 2 inconclusive, 3 preflight refused, 64 usage.
import { Buffer } from 'node:buffer';
import { execFileSync, spawnSync } from 'node:child_process';
import { createCipheriv, createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { cpus, release, tmpdir, totalmem } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { setImmediate, setTimeout } from 'node:timers';
import { URL, fileURLToPath } from 'node:url';
import {
  CodecBusyError,
  MAX_TEXT_BYTES,
  calculateDigest,
  createTextEncoding,
} from '../../dist/src/index.js';
import { TextEncodingService } from '../../dist/src/encoding/text-encoding.service.js';
import { DEFAULT_ADMISSION } from '../../dist/src/encoding/frame.types.js';

const encoding = createTextEncoding();
const encodeFull = (text) => encoding.encodeFull(text);
const encodeDelta = (text, baseText) => encoding.encodeDelta(text, baseText);
const decodeChain = (frames, digest) => encoding.decodeChain(frames, digest);

const SELF = fileURLToPath(import.meta.url);
const KIB = 1024;
const MIB = 1024 * KIB;
const KINDS = ['prose', 'entropy'];
const OPS = ['encodeFull', 'encodeDelta', 'decodeFull', 'decodeDelta'];
const PHASES = {
  decode: ['decodeFull', 'decodeDelta'],
  mixed: OPS,
};
const LOOP_P99_LIMIT_MS = 50;
const LOOP_RESOLUTION_MS = 10;
const MIN_LOOP_SAMPLES = 100;
const SEED = 20261207;
/** Above the admission threshold even after base64 text compresses to about three quarters. */
const SATURATION_BYTES = 1_572_864;
const OVERFLOW = 4;

const PROFILES = {
  smoke: {
    sizes: { ordinary: 16 * KIB, large: MIB + 64 * KIB },
    levels: [8],
    singleRepeats: 2,
    minPhaseMs: 200,
    maxOpsPerClient: 3,
    childTimeoutMs: 60_000,
    totalTimeoutMs: 300_000,
    maxOldSpaceMiB: 1024,
    minAvailableBytes: 1024 * MIB,
    judgeLoopDelay: false,
  },
  full: {
    sizes: { ordinary: 64 * KIB, large: MAX_TEXT_BYTES },
    levels: [8, 16, 64],
    singleRepeats: 5,
    minPhaseMs: 5_000,
    maxOpsPerClient: 500,
    childTimeoutMs: 600_000,
    totalTimeoutMs: 5_400_000,
    maxOldSpaceMiB: 4096,
    maxCgroupBytes: 6 * 1024 * MIB,
    judgeLoopDelay: true,
  },
};

const CGROUP_ROOT = '/sys/fs/cgroup';
const HEADROOM_BYTES = 1024 * MIB;

// ---- measurement helpers ----------------------------------------------------------------------

const ms = (n) => Math.round(n * 100) / 100;
const sleep = (n) => new Promise((resolve) => setTimeout(resolve, n));
const tick = () => new Promise((resolve) => setImmediate(resolve));

function procBytes(file, key) {
  try {
    const match = readFileSync(file, 'utf8').match(
      new RegExp(`^${key}:\\s+(\\d+) kB`, 'm'),
    );
    return match ? Number(match[1]) * KIB : undefined;
  } catch {
    return undefined;
  }
}
const peakRss = () =>
  procBytes('/proc/self/status', 'VmHWM') ??
  process.resourceUsage().maxRSS * KIB;

function memorySince(baselineRss) {
  const peak = peakRss();
  return {
    baselineRssBytes: baselineRss,
    peakRssBytes: peak,
    peakOverBaselineBytes: peak - baselineRss,
  };
}

// ---- fixtures ---------------------------------------------------------------------------------

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Exactly `bytes` UTF-8 bytes. Has non-Latin-1 characters, so V8 holds it as a two-byte string. */
function prose(bytes, seed) {
  const random = mulberry32(seed);
  const syllable = () =>
    'bcdfgklmnprstv'[Math.floor(random() * 14)] +
    'aeiou'[Math.floor(random() * 5)];
  const words = Array.from(
    { length: 5000 },
    () => syllable() + syllable() + (random() < 0.5 ? syllable() : ''),
  );
  const parts = [];
  for (let length = 0; length < bytes + 64;) {
    const roll = random();
    const mark = roll < 0.02 ? ' — ' : roll < 0.1 ? '. ' : ' ';
    const part = words[Math.floor(random() * words.length)] + mark;
    parts.push(part);
    length += part.length;
  }
  const full = Buffer.from(parts.join(''), 'utf8');
  let end = bytes;
  while ((full[end] & 0xc0) === 0x80) end -= 1;
  return full.toString('utf8', 0, end) + '.'.repeat(bytes - end);
}

/** Deterministic base64 of an AES-CTR key stream: about six bits of entropy per byte. */
function entropy(bytes, seed) {
  const key = createHash('sha256')
    .update(`codec-qualification:${seed}`)
    .digest();
  return createCipheriv('aes-256-ctr', key, Buffer.alloc(16))
    .update(Buffer.alloc(Math.ceil((bytes * 3) / 4) + 3))
    .toString('base64')
    .slice(0, bytes);
}

/** Overwrites 200 bytes in the middle, on character boundaries; the byte length is unchanged. */
function edit(text) {
  const bytes = Buffer.from(text, 'utf8');
  let start = Math.floor(bytes.length / 2);
  let end = start + 200;
  while ((bytes[start] & 0xc0) === 0x80) start -= 1;
  while ((bytes[end] & 0xc0) === 0x80) end += 1;
  bytes.fill('E', start, end);
  return bytes.toString('utf8');
}

const fileOf = (dir, name) => path.join(dir, name);
const readText = (dir, name) => readFileSync(fileOf(dir, name), 'utf8');
const readFrame = (dir, name, encoding) => ({
  encoding,
  payload: readFileSync(fileOf(dir, name)),
});

/** Writes one base/target pair and their frames, after a byte-exact round trip of each. */
async function prepare({ dir, id, kind, bytes }) {
  const base =
    kind === 'repetitive'
      ? 'a'.repeat(bytes)
      : (kind === 'prose' ? prose : entropy)(bytes, SEED);
  const target = edit(base);
  const full = await encodeFull(base);
  const targetFull = await encodeFull(target);
  const delta = await encodeDelta(target, base);
  const checks = [
    [base, [full]],
    [target, [targetFull]],
    [target, [full, delta]],
  ];
  for (const [expected, chain] of checks) {
    const decoded = await decodeChain(chain, calculateDigest(expected));
    if (decoded !== expected || Buffer.byteLength(decoded) !== bytes) {
      throw new Error(`round trip is not exact: ${id}`);
    }
  }
  writeFileSync(fileOf(dir, `${id}.base`), base);
  writeFileSync(fileOf(dir, `${id}.target`), target);
  writeFileSync(fileOf(dir, `${id}.full`), full.payload);
  writeFileSync(fileOf(dir, `${id}.delta`), delta.payload);
  return {
    textBytes: bytes,
    baseDigest: calculateDigest(base),
    targetDigest: calculateDigest(target),
    full: { encoding: full.encoding, payloadBytes: full.payload.length },
    delta: { encoding: delta.encoding, payloadBytes: delta.payload.length },
  };
}

/** Loaders for one fixture. Each reads once, so callers of one set share its inputs. */
function inputsOf({ dir, id, meta }) {
  const once = (load) => {
    let value;
    return () => (value ??= load());
  };
  return {
    meta,
    base: once(() => readText(dir, `${id}.base`)),
    target: once(() => readText(dir, `${id}.target`)),
    full: once(() => readFrame(dir, `${id}.full`, meta.full.encoding)),
    delta: once(() => readFrame(dir, `${id}.delta`, meta.delta.encoding)),
  };
}

/** Loads exactly what a caller of `op` holds; `expects` names its reference output. */
function request(op, inputs) {
  const { meta } = inputs;
  if (op === 'encodeFull') {
    const base = inputs.base();
    return { run: () => encodeFull(base), expects: 'full' };
  }
  if (op === 'encodeDelta') {
    const base = inputs.base();
    const target = inputs.target();
    return { run: () => encodeDelta(target, base), expects: 'delta' };
  }
  if (op === 'decodeFull') {
    const chain = [inputs.full()];
    return {
      run: () => decodeChain(chain, meta.baseDigest),
      expects: 'baseText',
    };
  }
  const chain = [inputs.full(), inputs.delta()];
  return {
    run: () => decodeChain(chain, meta.targetDigest),
    expects: 'targetText',
  };
}

/** Changes the last character or byte; no generated text contains '#'. */
function damaged(value) {
  if (typeof value === 'string') return `${value.slice(0, -1)}#`;
  const copy = Buffer.from(value);
  copy[copy.length - 1] ^= 1;
  return copy;
}

/** Reference outputs for cheap exact comparison; encoding is deterministic for equal input. */
function references({ dir, id, damageReferences }) {
  const loaded = {
    full: readFileSync(fileOf(dir, `${id}.full`)),
    delta: readFileSync(fileOf(dir, `${id}.delta`)),
    baseText: readText(dir, `${id}.base`),
    targetText: readText(dir, `${id}.target`),
  };
  if (!damageReferences) return loaded;
  return Object.fromEntries(
    Object.entries(loaded).map(([key, value]) => [key, damaged(value)]),
  );
}
const matches = (output, expected) =>
  typeof output === 'string'
    ? output === expected
    : output.payload.equals(expected);

// ---- scenarios (each runs in a child process) -------------------------------------------------

async function single(spec) {
  const baselineRss = process.memoryUsage.rss();
  const started = performance.now();
  const { run, expects } = request(spec.op, inputsOf(spec));
  const loaded = performance.now();
  const output = await run();
  const finished = performance.now();
  const memory = memorySince(baselineRss);

  const repeatsMs = [];
  for (let i = 1; i < spec.profile.singleRepeats; i += 1) {
    const from = performance.now();
    await run();
    repeatsMs.push(ms(performance.now() - from));
  }
  // Verification allocates, so it runs after the peak was read.
  const exact = matches(output, references(spec)[expects]);
  return {
    inputLoadMs: ms(loaded - started),
    operationMs: ms(finished - loaded),
    repeatOperationMs: repeatsMs,
    ...memory,
    assertions: [{ id: 'exact-output', pass: exact }],
  };
}

async function load(spec) {
  const { concurrency, inputs, phase, profile } = spec;
  const ops = PHASES[phase];
  const expected = references(spec);
  const baselineRss = process.memoryUsage.rss();
  const shared = inputs === 'shared' ? inputsOf(spec) : undefined;
  // One entry per outstanding caller. Independent callers each allocate their own input here,
  // before the delay monitor starts, and keep it for as long as they stay outstanding.
  const clients = Array.from({ length: concurrency }, (_, index) => {
    const op = ops[index % ops.length];
    return { op, ...request(op, shared ?? inputsOf(spec)) };
  });

  const counts = { attempted: 0, accepted: 0, refused: 0, failed: 0 };
  const latencies = Object.fromEntries(ops.map((op) => [op, []]));
  let firstFailure;
  let outstanding = 0;
  let peakOutstanding = 0;

  const delay = monitorEventLoopDelay({ resolution: LOOP_RESOLUTION_MS });
  delay.enable();
  await sleep(LOOP_RESOLUTION_MS * 3); // the first timer callback only primes the monitor
  const started = performance.now();
  const drive = async (client) => {
    let done = 0;
    do {
      counts.attempted += 1;
      outstanding += 1;
      peakOutstanding = Math.max(peakOutstanding, outstanding);
      const from = performance.now();
      try {
        const output = await client.run();
        if (!matches(output, expected[client.expects])) {
          throw new Error('output differs from the reference');
        }
        counts.accepted += 1;
        latencies[client.op].push(performance.now() - from);
      } catch (error) {
        if (error instanceof CodecBusyError) counts.refused += 1;
        else {
          counts.failed += 1;
          firstFailure ??= `${client.op}: ${error?.stack ?? error}`;
        }
      } finally {
        outstanding -= 1;
      }
      done += 1;
    } while (
      performance.now() - started < profile.minPhaseMs &&
      done < profile.maxOpsPerClient
    );
  };
  const running = [];
  for (const client of clients) {
    running.push(drive(client));
    await tick(); // one arrival per loop turn, not one synchronous burst
  }
  await Promise.all(running);
  const elapsedMs = ms(performance.now() - started);
  await sleep(LOOP_RESOLUTION_MS * 3);
  delay.disable();

  const quantile = (values, p) =>
    values.length === 0
      ? null
      : ms(values[Math.min(values.length - 1, Math.floor(p * values.length))]);
  const latencyMs = Object.fromEntries(
    Object.entries(latencies).map(([op, values]) => {
      values.sort((a, b) => a - b);
      return [
        op,
        {
          count: values.length,
          p50: quantile(values, 0.5),
          p99: quantile(values, 0.99),
          max: quantile(values, 1),
        },
      ];
    }),
  );
  const loop = {
    resolutionMs: LOOP_RESOLUTION_MS,
    samples: delay.count,
    p50Ms: ms(delay.percentile(50) / 1e6),
    p99Ms: ms(delay.percentile(99) / 1e6),
    maxMs: ms(delay.max / 1e6),
    limitP99Ms: LOOP_P99_LIMIT_MS,
  };
  const verdict = !profile.judgeLoopDelay
    ? { pass: null, status: 'NOT_ASSERTED' }
    : loop.samples < MIN_LOOP_SAMPLES && loop.p99Ms < LOOP_P99_LIMIT_MS
      ? { pass: null, status: 'INCONCLUSIVE' }
      : { pass: loop.p99Ms < LOOP_P99_LIMIT_MS };
  return {
    elapsedMs,
    counts,
    peakOutstanding,
    firstFailure,
    latencyMs,
    eventLoopDelay: loop,
    ...memorySince(baselineRss),
    assertions: [
      { id: 'no-failed-operations', pass: counts.failed === 0 },
      { id: 'no-refusal-within-bound', pass: counts.refused === 0 },
      { id: 'event-loop-delay-p99', ...verdict },
    ],
  };
}

async function tally(promises) {
  const settled = await Promise.allSettled(promises);
  const busy = (r) =>
    r.status === 'rejected' && r.reason instanceof CodecBusyError;
  return {
    attempted: settled.length,
    accepted: settled.filter((r) => r.status === 'fulfilled').length,
    refused: settled.filter(busy).length,
    failed: settled.filter((r) => r.status === 'rejected' && !busy(r)).length,
  };
}
const counted = (c, accepted, refused) =>
  c.accepted === accepted && c.refused === refused && c.failed === 0;

/** The shipped limiter saturated with just-metered encodes, so its waiters are directly observable. */
async function saturationLimiter() {
  const { permits, maxWaiters, thresholdBytes } = DEFAULT_ADMISSION;
  const limited = new TextEncodingService(DEFAULT_ADMISSION);
  const metered = 'm'.repeat(thresholdBytes + 1);
  const calls = Array.from({ length: permits + maxWaiters + OVERFLOW }, () =>
    limited.encodeFull(metered),
  );
  const outcome = tally(calls);
  const held = { waiting: limited.waiting };
  const small = await limited.encodeFull('m'.repeat(thresholdBytes));
  const counts = await outcome;
  const after = await tally(
    Array.from({ length: permits + maxWaiters }, () =>
      limited.encodeFull(metered),
    ),
  );
  return {
    policy: DEFAULT_ADMISSION,
    held,
    counts,
    afterDrain: after,
    assertions: [
      {
        id: 'policy-is-4-permits-64-waiters',
        pass: permits === 4 && maxWaiters === 64,
      },
      {
        id: 'bounded-active-and-waiting',
        pass:
          counts.accepted - held.waiting === permits &&
          held.waiting === maxWaiters,
      },
      {
        id: 'overflow-refused-CodecBusyError',
        pass: counted(counts, permits + maxWaiters, OVERFLOW),
      },
      { id: 'at-threshold-not-limited', pass: small.encoding === 'zstd' },
      {
        id: 'recovers-after-drain',
        pass: counted(after, permits + maxWaiters, 0) && limited.waiting === 0,
      },
    ],
  };
}

/** The same bound through the public codec exports. */
async function saturationCodec(spec) {
  const bound = DEFAULT_ADMISSION.permits + DEFAULT_ADMISSION.maxWaiters;
  const baselineRss = process.memoryUsage.rss();
  const shared = request(spec.op, inputsOf(spec));
  const expected = references(spec)[shared.expects];
  const verified = async () => {
    if (!matches(await shared.run(), expected)) {
      throw new Error('output differs from the reference');
    }
  };
  const counts = await tally(
    Array.from({ length: bound + OVERFLOW }, verified),
  );
  const after = await tally(Array.from({ length: bound }, verified));
  return {
    inputPayloadBytes: spec.meta.full.payloadBytes,
    counts,
    afterDrain: after,
    ...memorySince(baselineRss),
    assertions: [
      {
        id: 'overflow-refused-CodecBusyError',
        pass: counted(counts, bound, OVERFLOW),
      },
      { id: 'recovers-after-drain', pass: counted(after, bound, 0) },
      ...(spec.kind === 'repetitive'
        ? [
            {
              id: 'payload-below-threshold',
              pass:
                spec.meta.full.payloadBytes <= DEFAULT_ADMISSION.thresholdBytes,
            },
          ]
        : []),
    ],
  };
}

/** The exactness checks of `single` and `load` must reject every output against wrong references. */
async function negativeControl(spec) {
  const wrong = { ...spec, damageReferences: true };
  const accepted = [];
  for (const op of OPS) {
    const result = await single({ ...wrong, op });
    if (result.assertions[0].pass) accepted.push(op);
  }
  const { counts } = await load({
    ...wrong,
    concurrency: OPS.length,
    inputs: 'shared',
    phase: 'mixed',
  });
  return {
    wronglyAccepted: accepted,
    counts,
    assertions: [
      { id: 'single-rejects-wrong-output', pass: accepted.length === 0 },
      {
        id: 'load-rejects-wrong-output',
        pass:
          counts.accepted === 0 &&
          counts.refused === 0 &&
          counts.failed === counts.attempted,
      },
    ],
  };
}

const SCENARIOS = {
  prepare,
  single,
  load,
  saturationLimiter,
  saturationCodec,
  negativeControl,
};

// ---- orchestration ----------------------------------------------------------------------------

function runtime() {
  let revision;
  try {
    revision = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: path.dirname(SELF),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    revision = null;
  }
  const hash = (relative) =>
    createHash('sha256')
      .update(readFileSync(new URL(relative, import.meta.url)))
      .digest('hex');
  return {
    revision,
    harnessSha256: hash('./codec.mjs'),
    distSha256: {
      'index.js': hash('../../dist/src/index.js'),
      'text-encoding.service.js': hash(
        '../../dist/src/encoding/text-encoding.service.js',
      ),
    },
    node: process.versions.node,
    v8: process.versions.v8,
    zstd: process.versions.zstd,
    platform: `${process.platform}/${process.arch}`,
    kernel: release(),
    cpuModel: cpus()[0]?.model,
    cpuCount: cpus().length,
    totalMemoryBytes: totalmem(),
    availableMemoryBytes: procBytes('/proc/meminfo', 'MemAvailable') ?? null,
    uvThreadpoolSize: process.env.UV_THREADPOOL_SIZE ?? 'default (4)',
    cgroupMemoryMaxBytes: Number.isFinite(cgroupLimit('memory.max'))
      ? cgroupLimit('memory.max')
      : null,
  };
}

/** The tightest value of a cgroup v2 limit from this process's group up to the root. */
function cgroupLimit(file) {
  let limit = Infinity;
  try {
    const own = readFileSync('/proc/self/cgroup', 'utf8').match(
      /^0::(.*)$/m,
    )[1];
    for (let group = own; ; group = path.dirname(group)) {
      try {
        const value = readFileSync(
          path.join(CGROUP_ROOT, group, file),
          'utf8',
        ).trim();
        if (value !== 'max') limit = Math.min(limit, Number(value));
      } catch {
        // The root group has no limit files.
      }
      if (group === '/') break;
    }
  } catch {
    return Infinity;
  }
  return limit;
}

/** Why `mode` must not run here, or undefined when it may. */
function refusal(mode) {
  const profile = PROFILES[mode];
  const available = procBytes('/proc/meminfo', 'MemAvailable');
  if (profile.maxCgroupBytes === undefined) {
    return available !== undefined && available < profile.minAvailableBytes
      ? `needs ${profile.minAvailableBytes} bytes available, found ${available}`
      : undefined;
  }
  const cap = cgroupLimit('memory.max');
  if (!(cap <= profile.maxCgroupBytes)) {
    return `needs a cgroup memory.max of at most ${profile.maxCgroupBytes} bytes, found ${cap}`;
  }
  if (cgroupLimit('memory.swap.max') !== 0)
    return 'needs cgroup memory.swap.max 0';
  if (!(available >= cap + HEADROOM_BYTES)) {
    return `needs the ${cap} byte cap plus ${HEADROOM_BYTES} available, found ${available}`;
  }
  return undefined;
}

function main(mode) {
  const profile = PROFILES[mode];
  const identity = runtime();
  const refused = refusal(mode);
  if (refused) {
    process.stderr.write(`refused: ${mode} ${refused}\n`);
    return 3;
  }
  if (mode === 'full' && release().toLowerCase().includes('microsoft')) {
    process.stderr.write(
      'warning: WSL memory figures do not show Windows host pressure; check the host first\n',
    );
  }

  const dir = mkdtempSync(path.join(tmpdir(), 'codec-qualification-'));
  const deadline = Date.now() + profile.totalTimeoutMs;
  const results = [];
  const startedAt = new Date().toISOString();

  const child = (scenario, params, spec) => {
    const label = `${scenario} ${JSON.stringify(params)}`;
    process.stderr.write(`${label}\n`);
    const remaining = deadline - Date.now();
    const run =
      remaining > 0
        ? spawnSync(
            process.execPath,
            [`--max-old-space-size=${profile.maxOldSpaceMiB}`, SELF, '--child'],
            {
              input: JSON.stringify({
                scenario,
                ...params,
                ...spec,
                dir,
                profile,
              }),
              encoding: 'utf8',
              timeout: Math.min(profile.childTimeoutMs, remaining),
              killSignal: 'SIGKILL',
              maxBuffer: 8 * MIB,
            },
          )
        : { status: null, signal: 'total-timeout', stdout: '', stderr: '' };
    if (run.status === 0) return JSON.parse(run.stdout);
    return {
      error: {
        status: run.status,
        signal: run.signal,
        stderr: String(run.stderr).slice(-2000),
      },
      assertions: [{ id: 'scenario-completed', pass: false }],
    };
  };
  const record = (scenario, params, spec) => {
    results.push({ scenario, params, ...child(scenario, params, spec) });
  };

  try {
    const metas = {};
    const fixture = (kind, bytes) => {
      const id = `${kind}-${bytes}`;
      if (!metas[id]) {
        const meta = child('prepare', { id, kind, bytes });
        if (meta.error) {
          results.push({ scenario: 'prepare', params: { id }, ...meta });
          return undefined;
        }
        metas[id] = meta;
      }
      return { id, meta: metas[id] };
    };

    record('saturationLimiter', {});
    const saturation = fixture('entropy', SATURATION_BYTES);
    if (saturation) {
      record('saturationCodec', { op: 'encodeFull' }, saturation);
    }
    // Compressed payloads far below the threshold are metered like any other reconstruction.
    const repetitive = fixture('repetitive', profile.sizes.large);
    if (repetitive) {
      for (const op of ['decodeFull', 'decodeDelta']) {
        record('saturationCodec', { op, kind: 'repetitive' }, repetitive);
      }
    }
    const control = fixture('entropy', profile.sizes.ordinary);
    if (control) record('negativeControl', {}, control);

    for (const kind of KINDS) {
      for (const [size, bytes] of Object.entries(profile.sizes)) {
        const spec = fixture(kind, bytes);
        if (!spec) continue;
        for (const op of OPS) {
          record('single', { kind, size, bytes, op }, spec);
        }
        for (const concurrency of profile.levels) {
          for (const inputs of ['shared', 'independent']) {
            for (const phase of Object.keys(PHASES)) {
              record(
                'load',
                { kind, size, bytes, concurrency, inputs, phase },
                spec,
              );
            }
          }
        }
      }
    }

    const assertions = results.flatMap((r) =>
      r.assertions.map((a) => ({
        scenario: r.scenario,
        params: r.params,
        id: a.id,
        status: a.status ?? (a.pass ? 'PASS' : 'FAIL'),
      })),
    );
    const total = (status) =>
      assertions.filter((a) => a.status === status).length;
    const summary = {
      pass: total('PASS'),
      fail: total('FAIL'),
      inconclusive: total('INCONCLUSIVE'),
      notAsserted: total('NOT_ASSERTED'),
      failures: assertions.filter((a) => a.status === 'FAIL'),
    };
    process.stdout.write(
      `${JSON.stringify(
        {
          qualification: 'STOR-Q1 codec',
          mode,
          startedAt,
          finishedAt: new Date().toISOString(),
          runtime: identity,
          workload: {
            seed: SEED,
            saturationBytes: SATURATION_BYTES,
            ...profile,
          },
          fixtures: metas,
          results,
          summary,
        },
        null,
        2,
      )}\n`,
    );
    return summary.fail > 0 ? 1 : summary.inconclusive > 0 ? 2 : 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const [flag, ...extra] = process.argv.slice(2);
if (flag === '--child') {
  const spec = JSON.parse(readFileSync(0, 'utf8'));
  process.stdout.write(JSON.stringify(await SCENARIOS[spec.scenario](spec)));
} else if (extra.length === 0 && flag === '--preflight') {
  const refused = refusal('full');
  process.stdout.write(
    refused ? `refused: full ${refused}\n` : 'full is allowed here\n',
  );
  process.exitCode = refused ? 3 : 0;
} else if (extra.length === 0 && (flag === '--smoke' || flag === '--full')) {
  process.exitCode = main(flag.slice(2));
} else {
  process.stderr.write('usage: codec.mjs --smoke | --full | --preflight\n');
  process.exitCode = 64;
}
