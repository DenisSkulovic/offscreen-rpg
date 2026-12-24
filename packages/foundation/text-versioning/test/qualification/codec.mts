// STOR-Q1 / WVW-10 G03, codec portion only. Opt-in: nothing runs without --smoke or --full, and
// no test script of the package matches this directory. Needs the built package (dist/). Prints one JSON report on stdout; progress goes to stderr.
//
//   node test/qualification/codec.mts --smoke   small sizes, 8 outstanding, no latency verdict
//   node test/qualification/codec.mts --full    8 MiB, 8/16/64 outstanding, p99 verdict
//   node test/qualification/codec.mts --preflight   would --full be allowed here? Runs nothing
//
// --full runs only inside a cgroup that caps this whole process tree (memory.max of 6 GiB or
// less, memory.swap.max 0), with that much memory available plus 1 GiB. A V8 heap flag does not
// bound Buffers or native codec state. Where a systemd session exists:
//   sudo systemd-run --scope --uid="$USER" -p MemoryMax=4G -p MemorySwapMax=0 -p OOMPolicy=continue \
//     -- "$(command -v node)" <path>/codec.mts --full > codec-full.json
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
  type Frame,
  CodecBusyError,
  MAX_TEXT_BYTES,
  calculateDigest,
  createTextEncoding,
} from '../../dist/src/index.js';
import { TextEncodingService } from '../../dist/src/encoding/text-encoding.service.js';
import { DEFAULT_ADMISSION } from '../../dist/src/encoding/frame.types.js';
import { z } from 'zod';

const encoding = createTextEncoding();
const encodeFull = (text: string) => encoding.encodeFull(text);
const encodeDelta = (text: string, baseText: string) =>
  encoding.encodeDelta(text, baseText);
const decodeChain = (frames: readonly Frame[], digest: string) =>
  encoding.decodeChain(frames, digest);

const SELF = fileURLToPath(import.meta.url);
const KIB = 1024;
const MIB = 1024 * KIB;
const KINDS = ['prose', 'entropy'] as const;
const OPS = ['encodeFull', 'encodeDelta', 'decodeFull', 'decodeDelta'] as const;
const PHASES = {
  decode: ['decodeFull', 'decodeDelta'],
  mixed: OPS,
} as const;
const LOOP_P99_LIMIT_MS = 50;
const LOOP_RESOLUTION_MS = 10;
const MIN_LOOP_SAMPLES = 100;
const SEED = 20261207;
/** Above the admission threshold even after base64 text compresses to about three quarters. */
const SATURATION_BYTES = 1_572_864;
const OVERFLOW = 4;

interface Profile {
  readonly sizes: { readonly ordinary: number; readonly large: number };
  /** How many callers are outstanding at once, one load scenario for each. */
  readonly levels: readonly number[];
  readonly singleRepeats: number;
  readonly minPhaseMs: number;
  readonly maxOpsPerClient: number;
  readonly childTimeoutMs: number;
  readonly totalTimeoutMs: number;
  readonly maxOldSpaceMiB: number;
  /** Without a cgroup cap, what must be available; with one, the cap. */
  readonly minAvailableBytes?: number;
  readonly maxCgroupBytes?: number;
  readonly judgeLoopDelay: boolean;
}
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
} satisfies Record<string, Profile>;
type Mode = keyof typeof PROFILES;

const CGROUP_ROOT = '/sys/fs/cgroup';
const HEADROOM_BYTES = 1024 * MIB;

// ---- what crosses between the processes -------------------------------------------------------

const frameMetaSchema = z.object({
  encoding: z.enum(['raw', 'zstd', 'zstd-delta']),
  payloadBytes: z.number(),
});
const metaSchema = z.object({
  textBytes: z.number(),
  baseDigest: z.string(),
  targetDigest: z.string(),
  full: frameMetaSchema,
  delta: frameMetaSchema,
});
type Meta = z.infer<typeof metaSchema>;

const opSchema = z.enum(OPS);
type Op = z.infer<typeof opSchema>;
const kindSchema = z.enum([...KINDS, 'repetitive']);
const runSchema = z.object({
  dir: z.string(),
  mode: z.enum(['smoke', 'full']),
});
/** A scenario on one prepared fixture. */
const fixtureSchema = runSchema.extend({ id: z.string(), meta: metaSchema });
type OnFixture = z.infer<typeof fixtureSchema> & {
  /** Compare with wrong references, which every check must then refuse. */
  readonly damageReferences?: boolean;
};
const prepareSchema = runSchema.extend({
  scenario: z.literal('prepare'),
  id: z.string(),
  kind: kindSchema,
  bytes: z.number(),
});
const singleSchema = fixtureSchema.extend({
  scenario: z.literal('single'),
  op: opSchema,
});
const loadSchema = fixtureSchema.extend({
  scenario: z.literal('load'),
  concurrency: z.number(),
  inputs: z.enum(['shared', 'independent']),
  phase: z.enum(['decode', 'mixed']),
});
const saturationCodecSchema = fixtureSchema.extend({
  scenario: z.literal('saturationCodec'),
  op: opSchema,
  kind: kindSchema.optional(),
});
const specSchema = z.discriminatedUnion('scenario', [
  prepareSchema,
  singleSchema,
  loadSchema,
  runSchema.extend({ scenario: z.literal('saturationLimiter') }),
  saturationCodecSchema,
  fixtureSchema.extend({ scenario: z.literal('negativeControl') }),
]);
type Spec = z.infer<typeof specSchema>;
type Scenario = Spec['scenario'];
type LoadSpec = OnFixture & Omit<z.infer<typeof loadSchema>, 'scenario'>;

const assertionSchema = z.object({
  id: z.string(),
  /** Null when this mode gives no verdict; `status` then says why. */
  pass: z.boolean().nullable(),
  status: z.enum(['NOT_ASSERTED', 'INCONCLUSIVE']).optional(),
});
type Assertion = z.infer<typeof assertionSchema>;
const outcomeSchema = z.looseObject({ assertions: z.array(assertionSchema) });
type Outcome = z.infer<typeof outcomeSchema>;

// ---- measurement helpers ----------------------------------------------------------------------

const ms = (n: number) => Math.round(n * 100) / 100;
const sleep = (n: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, n);
  });
const tick = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

function procBytes(file: string, key: string): number | undefined {
  try {
    const match = new RegExp(`^${key}:\\s+(\\d+) kB`, 'm').exec(
      readFileSync(file, 'utf8'),
    );
    return match ? Number(match[1]) * KIB : undefined;
  } catch {
    return undefined;
  }
}
const peakRss = () =>
  procBytes('/proc/self/status', 'VmHWM') ??
  process.resourceUsage().maxRSS * KIB;

function memorySince(baselineRss: number) {
  const peak = peakRss();
  return {
    baselineRssBytes: baselineRss,
    peakRssBytes: peak,
    peakOverBaselineBytes: peak - baselineRss,
  };
}

// ---- fixtures ---------------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Whether the byte is inside a character, so that a text cannot be cut before it. */
const isContinuation = (bytes: Buffer, at: number): boolean =>
  ((bytes[at] ?? 0) & 0xc0) === 0x80;

/** Exactly `bytes` UTF-8 bytes. Has non-Latin-1 characters, so V8 holds it as a two-byte string. */
function prose(bytes: number, seed: number): string {
  const random = mulberry32(seed);
  const syllable = () =>
    'bcdfgklmnprstv'.charAt(Math.floor(random() * 14)) +
    'aeiou'.charAt(Math.floor(random() * 5));
  const words = Array.from(
    { length: 5000 },
    () => syllable() + syllable() + (random() < 0.5 ? syllable() : ''),
  );
  const parts: string[] = [];
  for (let length = 0; length < bytes + 64;) {
    const roll = random();
    let mark = ' ';
    if (roll < 0.02) {
      mark = ' — ';
    } else if (roll < 0.1) {
      mark = '. ';
    }
    const part = `${words[Math.floor(random() * words.length)] ?? ''}${mark}`;
    parts.push(part);
    length += part.length;
  }
  const full = Buffer.from(parts.join(''), 'utf8');
  let end = bytes;
  while (isContinuation(full, end)) {
    end -= 1;
  }
  return full.toString('utf8', 0, end) + '.'.repeat(bytes - end);
}

/** Deterministic base64 of an AES-CTR key stream: about six bits of entropy per byte. */
function entropy(bytes: number, seed: number): string {
  const key = createHash('sha256')
    .update(`codec-qualification:${String(seed)}`)
    .digest();
  return createCipheriv('aes-256-ctr', key, Buffer.alloc(16))
    .update(Buffer.alloc(Math.ceil((bytes * 3) / 4) + 3))
    .toString('base64')
    .slice(0, bytes);
}

/** Overwrites 200 bytes in the middle, on character boundaries; the byte length is unchanged. */
function edit(text: string): string {
  const bytes = Buffer.from(text, 'utf8');
  let start = Math.floor(bytes.length / 2);
  let end = start + 200;
  while (isContinuation(bytes, start)) {
    start -= 1;
  }
  while (isContinuation(bytes, end)) {
    end += 1;
  }
  bytes.fill('E', start, end);
  return bytes.toString('utf8');
}

const readText = (dir: string, name: string) =>
  readFileSync(path.join(dir, name), 'utf8');

/** Writes one base/target pair and their frames, after a byte-exact round trip of each. */
async function prepare({
  dir,
  id,
  kind,
  bytes,
}: z.infer<typeof prepareSchema>): Promise<Meta> {
  const base = {
    prose,
    entropy,
    repetitive: () => 'a'.repeat(bytes),
  }[kind](bytes, SEED);
  const target = edit(base);
  const full = await encodeFull(base);
  const targetFull = await encodeFull(target);
  const delta = await encodeDelta(target, base);
  const checks: readonly (readonly [string, readonly Frame[]])[] = [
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
  writeFileSync(path.join(dir, `${id}.base`), base);
  writeFileSync(path.join(dir, `${id}.target`), target);
  writeFileSync(path.join(dir, `${id}.full`), full.payload);
  writeFileSync(path.join(dir, `${id}.delta`), delta.payload);
  return {
    textBytes: bytes,
    baseDigest: calculateDigest(base),
    targetDigest: calculateDigest(target),
    full: { encoding: full.encoding, payloadBytes: full.payload.length },
    delta: { encoding: delta.encoding, payloadBytes: delta.payload.length },
  };
}

/** Loaders for one fixture. Each reads once, so callers of one set share its inputs. */
function inputsOf({ dir, id, meta }: OnFixture) {
  const once = <T,>(load: () => T): (() => T) => {
    let value: T | undefined;
    return () => (value ??= load());
  };
  return {
    meta,
    base: once(() => readText(dir, `${id}.base`)),
    target: once(() => readText(dir, `${id}.target`)),
    full: once(() => ({
      encoding: meta.full.encoding,
      payload: readFileSync(path.join(dir, `${id}.full`)),
    })),
    delta: once(() => ({
      encoding: meta.delta.encoding,
      payload: readFileSync(path.join(dir, `${id}.delta`)),
    })),
  };
}

/** One caller's operation, and which reference output it must give. */
interface Request {
  readonly run: () => Promise<Frame | string>;
  readonly expects: keyof References;
}

/** Loads exactly what a caller of `op` holds; `expects` names its reference output. */
function request(op: Op, inputs: ReturnType<typeof inputsOf>): Request {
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

/** No generated text contains '#'. */
const damagedText = (text: string): string => `${text.slice(0, -1)}#`;
function damagedBytes(bytes: Buffer): Buffer {
  const copy = Buffer.from(bytes);
  copy.writeUInt8(copy.readUInt8(copy.length - 1) ^ 1, copy.length - 1);
  return copy;
}

interface References {
  readonly full: Buffer;
  readonly delta: Buffer;
  readonly baseText: string;
  readonly targetText: string;
}

/** Reference outputs for cheap exact comparison; encoding is deterministic for equal input. */
function references({ dir, id, damageReferences }: OnFixture): References {
  const loaded = {
    full: readFileSync(path.join(dir, `${id}.full`)),
    delta: readFileSync(path.join(dir, `${id}.delta`)),
    baseText: readText(dir, `${id}.base`),
    targetText: readText(dir, `${id}.target`),
  };
  if (damageReferences !== true) {
    return loaded;
  }
  return {
    full: damagedBytes(loaded.full),
    delta: damagedBytes(loaded.delta),
    baseText: damagedText(loaded.baseText),
    targetText: damagedText(loaded.targetText),
  };
}
const matches = (output: Frame | string, expected: Buffer | string): boolean =>
  typeof output === 'string'
    ? output === expected
    : typeof expected !== 'string' && output.payload.equals(expected);

// ---- scenarios (each runs in a child process) -------------------------------------------------

async function single(spec: OnFixture & { readonly op: Op }) {
  const profile = PROFILES[spec.mode];
  const baselineRss = process.memoryUsage.rss();
  const started = performance.now();
  const { run, expects } = request(spec.op, inputsOf(spec));
  const loaded = performance.now();
  const output = await run();
  const finished = performance.now();
  const memory = memorySince(baselineRss);

  const repeatsMs: number[] = [];
  for (let i = 1; i < profile.singleRepeats; i += 1) {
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

function judgeLoopDelay(
  profile: Profile,
  samples: number,
  p99Ms: number,
): Omit<Assertion, 'id'> {
  if (!profile.judgeLoopDelay) {
    return { pass: null, status: 'NOT_ASSERTED' };
  }
  const pass = p99Ms < LOOP_P99_LIMIT_MS;
  // Too few samples can show that the limit was broken, never that it was kept.
  return pass && samples < MIN_LOOP_SAMPLES
    ? { pass: null, status: 'INCONCLUSIVE' }
    : { pass };
}

async function load(spec: LoadSpec) {
  const { concurrency, inputs, phase } = spec;
  const profile = PROFILES[spec.mode];
  const ops = PHASES[phase];
  const [firstOp] = ops;
  const expected = references(spec);
  const baselineRss = process.memoryUsage.rss();
  const shared = inputs === 'shared' ? inputsOf(spec) : undefined;
  // One entry per outstanding caller. Independent callers each allocate their own input here,
  // before the delay monitor starts, and keep it for as long as they stay outstanding.
  const clients = Array.from({ length: concurrency }, (_, index) => {
    const op = ops[index % ops.length] ?? firstOp;
    return { op, ...request(op, shared ?? inputsOf(spec)) };
  });

  const counts = { attempted: 0, accepted: 0, refused: 0, failed: 0 };
  const latencies = new Map<Op, number[]>(ops.map((op) => [op, []]));
  let firstFailure: string | undefined;
  let outstanding = 0;
  let peakOutstanding = 0;

  const delay = monitorEventLoopDelay({ resolution: LOOP_RESOLUTION_MS });
  delay.enable();
  await sleep(LOOP_RESOLUTION_MS * 3); // the first timer callback only primes the monitor
  const started = performance.now();
  const drive = async (client: (typeof clients)[number]) => {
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
        latencies.get(client.op)?.push(performance.now() - from);
      } catch (error) {
        if (error instanceof CodecBusyError) {
          counts.refused += 1;
        } else {
          counts.failed += 1;
          firstFailure ??= `${client.op}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`;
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
  const running: Promise<void>[] = [];
  for (const client of clients) {
    running.push(drive(client));
    await tick(); // one arrival per loop turn, not one synchronous burst
  }
  await Promise.all(running);
  const elapsedMs = ms(performance.now() - started);
  await sleep(LOOP_RESOLUTION_MS * 3);
  delay.disable();

  const quantile = (values: readonly number[], p: number) => {
    const at = Math.min(values.length - 1, Math.floor(p * values.length));
    const value = values[at];
    return value === undefined ? null : ms(value);
  };
  const latencyMs = Object.fromEntries(
    [...latencies].map(([op, values]) => {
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
      {
        id: 'event-loop-delay-p99',
        ...judgeLoopDelay(profile, loop.samples, loop.p99Ms),
      },
    ],
  };
}

interface Tally {
  readonly attempted: number;
  readonly accepted: number;
  readonly refused: number;
  readonly failed: number;
}

async function tally(promises: readonly Promise<unknown>[]): Promise<Tally> {
  const settled = await Promise.allSettled(promises);
  const busy = (r: PromiseSettledResult<unknown>) =>
    r.status === 'rejected' && r.reason instanceof CodecBusyError;
  return {
    attempted: settled.length,
    accepted: settled.filter((r) => r.status === 'fulfilled').length,
    refused: settled.filter(busy).length,
    failed: settled.filter((r) => r.status === 'rejected' && !busy(r)).length,
  };
}
const counted = (c: Tally, accepted: number, refused: number): boolean =>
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
async function saturationCodec(
  spec: Omit<z.infer<typeof saturationCodecSchema>, 'scenario'>,
) {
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
async function negativeControl(spec: OnFixture) {
  const wrong = { ...spec, damageReferences: true };
  const accepted: Op[] = [];
  for (const op of OPS) {
    const result = await single({ ...wrong, op });
    if (result.assertions.some(({ pass }) => pass)) {
      accepted.push(op);
    }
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

function runScenario(spec: Spec): Promise<object> {
  switch (spec.scenario) {
    case 'prepare':
      return prepare(spec);
    case 'single':
      return single(spec);
    case 'load':
      return load(spec);
    case 'saturationLimiter':
      return saturationLimiter();
    case 'saturationCodec':
      return saturationCodec(spec);
    case 'negativeControl':
      return negativeControl(spec);
  }
}

// ---- orchestration ----------------------------------------------------------------------------

function runtime() {
  let revision: string | null;
  try {
    revision = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: path.dirname(SELF),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    revision = null;
  }
  const hash = (relative: string) =>
    createHash('sha256')
      .update(readFileSync(new URL(relative, import.meta.url)))
      .digest('hex');
  return {
    revision,
    harnessSha256: hash('./codec.mts'),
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
function cgroupLimit(file: string): number {
  let limit = Infinity;
  try {
    const own = /^0::(.*)$/m.exec(
      readFileSync('/proc/self/cgroup', 'utf8'),
    )?.[1];
    if (own === undefined) {
      return Infinity;
    }
    for (let group = own; ; group = path.dirname(group)) {
      try {
        const value = readFileSync(
          path.join(CGROUP_ROOT, group, file),
          'utf8',
        ).trim();
        if (value !== 'max') {
          limit = Math.min(limit, Number(value));
        }
      } catch {
        // The root group has no limit files.
      }
      if (group === '/') {
        break;
      }
    }
  } catch {
    return Infinity;
  }
  return limit;
}

/** Why `mode` must not run here, or undefined when it may. */
function refusal(mode: Mode): string | undefined {
  const { minAvailableBytes = 0, maxCgroupBytes }: Profile = PROFILES[mode];
  const available = procBytes('/proc/meminfo', 'MemAvailable');
  if (maxCgroupBytes === undefined) {
    return available !== undefined && available < minAvailableBytes
      ? `needs ${String(minAvailableBytes)} bytes available, found ${String(available)}`
      : undefined;
  }
  const cap = cgroupLimit('memory.max');
  if (cap > maxCgroupBytes) {
    return `needs a cgroup memory.max of at most ${String(maxCgroupBytes)} bytes, found ${String(cap)}`;
  }
  if (cgroupLimit('memory.swap.max') !== 0) {
    return 'needs cgroup memory.swap.max 0';
  }
  if (available === undefined || available < cap + HEADROOM_BYTES) {
    return `needs the ${String(cap)} byte cap plus ${String(HEADROOM_BYTES)} available, found ${String(available)}`;
  }
  return undefined;
}

/** A prepared pair of texts, by the name of its files. */
interface Fixture {
  readonly id: string;
  readonly meta: Meta;
}
type Params = Readonly<Record<string, string | number>>;
type Result = { scenario: Scenario; params: Params } & Outcome;

function main(mode: Mode): number {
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
  const results: Result[] = [];
  const startedAt = new Date().toISOString();

  /** Runs one scenario in a process of its own; its answer, or why there is none. */
  const child = (
    scenario: Scenario,
    params: Params,
    fixture?: Fixture,
  ): { answer: unknown } | { failed: Outcome } => {
    process.stderr.write(`${scenario} ${JSON.stringify(params)}\n`);
    const remaining = deadline - Date.now();
    const run =
      remaining > 0
        ? spawnSync(
            process.execPath,
            [
              `--max-old-space-size=${String(profile.maxOldSpaceMiB)}`,
              SELF,
              '--child',
            ],
            {
              input: JSON.stringify({
                scenario,
                ...params,
                ...fixture,
                dir,
                mode,
              }),
              encoding: 'utf8',
              timeout: Math.min(profile.childTimeoutMs, remaining),
              killSignal: 'SIGKILL',
              maxBuffer: 8 * MIB,
            },
          )
        : { status: null, signal: 'total-timeout', stdout: '', stderr: '' };
    if (run.status === 0) {
      return { answer: JSON.parse(run.stdout) };
    }
    return {
      failed: {
        error: {
          status: run.status,
          signal: run.signal,
          stderr: run.stderr.slice(-2000),
        },
        assertions: [{ id: 'scenario-completed', pass: false }],
      },
    };
  };
  const record = (scenario: Scenario, params: Params, fixture?: Fixture) => {
    const run = child(scenario, params, fixture);
    results.push({
      scenario,
      params,
      ...('failed' in run ? run.failed : outcomeSchema.parse(run.answer)),
    });
  };

  try {
    const metas = new Map<string, Meta>();
    const prepared = (kind: string, bytes: number): Fixture | undefined => {
      const id = `${kind}-${String(bytes)}`;
      const known = metas.get(id);
      if (known) {
        return { id, meta: known };
      }
      const run = child('prepare', { id, kind, bytes });
      if ('failed' in run) {
        results.push({ scenario: 'prepare', params: { id }, ...run.failed });
        return undefined;
      }
      const meta = metaSchema.parse(run.answer);
      metas.set(id, meta);
      return { id, meta };
    };

    record('saturationLimiter', {});
    const saturation = prepared('entropy', SATURATION_BYTES);
    if (saturation) {
      record('saturationCodec', { op: 'encodeFull' }, saturation);
    }
    // Compressed payloads far below the threshold are metered like any other reconstruction.
    const repetitive = prepared('repetitive', profile.sizes.large);
    if (repetitive) {
      for (const op of ['decodeFull', 'decodeDelta']) {
        record('saturationCodec', { op, kind: 'repetitive' }, repetitive);
      }
    }
    const control = prepared('entropy', profile.sizes.ordinary);
    if (control) {
      record('negativeControl', {}, control);
    }

    for (const kind of KINDS) {
      for (const [size, bytes] of Object.entries(profile.sizes)) {
        const spec = prepared(kind, bytes);
        if (!spec) {
          continue;
        }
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
    const total = (status: string) =>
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
          fixtures: Object.fromEntries(metas),
          results,
          summary,
        },
        null,
        2,
      )}\n`,
    );
    if (summary.fail > 0) {
      return 1;
    }
    return summary.inconclusive > 0 ? 2 : 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const [flag, ...extra] = process.argv.slice(2);
if (flag === '--child') {
  const spec = specSchema.parse(JSON.parse(readFileSync(0, 'utf8')));
  process.stdout.write(JSON.stringify(await runScenario(spec)));
} else if (extra.length === 0 && flag === '--preflight') {
  const refused = refusal('full');
  process.stdout.write(
    refused ? `refused: full ${refused}\n` : 'full is allowed here\n',
  );
  process.exitCode = refused ? 3 : 0;
} else if (extra.length === 0 && (flag === '--smoke' || flag === '--full')) {
  process.exitCode = main(flag === '--full' ? 'full' : 'smoke');
} else {
  process.stderr.write('usage: codec.mts --smoke | --full | --preflight\n');
  process.exitCode = 64;
}
