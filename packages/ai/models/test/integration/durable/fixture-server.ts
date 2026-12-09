// AGF-06 T01: the durable specimen's fixture server (E1-B). Everything here lives in the TEST PARENT process and
// is reached by Worker children over loopback HTTP. It provides (a) an OpenRouter-compatible chat-completion
// fixture, (b) a contract-faithful MODELED Usage/lane port (AGF-01 source map, port contract items 1-11), (c) the
// isolation guard and Temporal CLI digest check and (d) the `existing-path` ephemeral Temporal dev server helper.
// The modeled port is NOT money evidence and not the real USG executor fence (that is C01). No credential, provider
// call or non-loopback network. Erasable TypeScript only. Only built-ins at module load; the Temporal testing SDK is
// imported lazily so Worker children that import the Usage client do not load it.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { TestWorkflowEnvironment } from '@temporalio/testing';
import type {
  AttemptRef,
  FinancialDisposition,
  GenerationPolicy,
  LaneAttempt,
  LaneBinding,
  LaneExecutor,
  LaneObservation,
  SettlementResult,
  StepOperationPorts,
} from '../../../dist/execution/execute-generation.js';

// ---- (c) isolation guard and CLI digest ---------------------------------------------------------------------
/** Digest of the pinned Temporal CLI 1.10.1 (EG-2). */
export const TEMPORAL_CLI_SHA256 =
  '960afddde142595ea4bf6c74f0213b4634a4ef2ef8778c2e930af2cce30d7c8a';

/**
 * Throws unless the process is Linux, sees exactly one network interface `lo`, and its environment is limited to
 * `TEMPORAL_CLI` plus the test runner's own `NODE_TEST_*` variables. Returns the `TEMPORAL_CLI` path.
 * Copies the idea (not the code) of the AGF-05 `requireOffline`, which rejects `TEMPORAL_CLI`.
 */
export function assertDurableIsolation(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const interfaces =
    process.platform === 'linux'
      ? readFileSync('/proc/net/dev', 'utf8')
          .trimEnd()
          .split('\n')
          .slice(2)
          .map((line) => line.split(':')[0]?.trim())
      : [];
  const envOk = Object.keys(env).every(
    (key) => key === 'TEMPORAL_CLI' || key.startsWith('NODE_TEST_'),
  );
  if (
    process.platform !== 'linux' ||
    interfaces.length !== 1 ||
    interfaces[0] !== 'lo' ||
    !envOk
  ) {
    throw new Error('AGENT_DURABLE_ISOLATION_REQUIRED');
  }
  const cli = env['TEMPORAL_CLI'];
  if (cli === undefined || cli === '' || !cli.startsWith('/')) {
    throw new Error('AGENT_DURABLE_CLI_PATH_REQUIRED');
  }
  return cli;
}

/** Throws unless the file's sha256 equals the pinned digest. Must run before the first server start. */
export function verifyTemporalCli(cliPath: string): void {
  const digest = createHash('sha256')
    .update(readFileSync(cliPath))
    .digest('hex');
  if (digest !== TEMPORAL_CLI_SHA256) {
    throw new Error('AGENT_DURABLE_CLI_DIGEST_MISMATCH');
  }
}

// ---- (d) ephemeral Temporal dev server (existing-path, loopback only) ----------------------------------------
export interface EphemeralTemporal {
  readonly env: TestWorkflowEnvironment;
  /** `127.0.0.1:<port>` */
  readonly address: string;
  readonly namespace: string;
  /** Idempotent: kills the server process and closes the connections. */
  teardown(): Promise<void>;
}

/** Verifies isolation and the digest, then starts the pinned CLI's dev server on 127.0.0.1 (random port, no UI). */
export async function startEphemeralTemporal(
  cliPath: string = assertDurableIsolation(),
): Promise<EphemeralTemporal> {
  verifyTemporalCli(cliPath);
  const { TestWorkflowEnvironment: Environment } =
    await import('@temporalio/testing');
  const env = await Environment.createLocal({
    server: {
      executable: { type: 'existing-path', path: cliPath },
      ip: '127.0.0.1',
      ui: false,
      log: { format: 'pretty', level: 'warn' },
    },
  });
  let done: Promise<void> | undefined;
  return {
    env,
    address: env.address,
    namespace: env.namespace ?? 'default',
    teardown: () => (done ??= env.teardown()),
  };
}

/** Runs `body` against a fresh ephemeral server and always tears it down (pass, fail or throw). */
export async function withEphemeralTemporal<T>(
  body: (server: EphemeralTemporal) => Promise<T>,
  cliPath?: string,
): Promise<T> {
  const server = await startEphemeralTemporal(cliPath);
  try {
    return await body(server);
  } finally {
    await server.teardown();
  }
}

// ---- barriers ------------------------------------------------------------------------------------------------
/** A single-shot hold: `arm()`, a request parks in `hold()`, the parent awaits `reached()` then `release()`s. */
export class Barrier {
  armed = false;
  parked = 0;
  private gate: Promise<void> | undefined;
  private open: (() => void) | undefined;
  private waiters: (() => void)[] = [];

  arm(): void {
    this.armed = true;
    this.gate = new Promise<void>((resolve) => {
      this.open = resolve;
    });
  }
  /** Resolves once at least one reply is parked; rejects after `timeoutMs`. */
  reached(timeoutMs = 60_000): Promise<void> {
    if (this.parked > 0) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('BARRIER_NOT_REACHED')),
        timeoutMs,
      );
      this.waiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
  /** Releases the parked reply and disarms (a later request passes straight through). */
  release(): void {
    this.armed = false;
    this.open?.();
    this.open = undefined;
  }
  /** Called by the server on the reply path. */
  async hold(): Promise<void> {
    if (!this.armed || this.gate === undefined) {
      return;
    }
    this.parked += 1;
    for (const waiter of this.waiters.splice(0)) {
      waiter();
    }
    await this.gate;
  }
}
export type BarrierName = 'B1' | 'B2';
export type ToolEndpoint = 'read' | 'write';

// ---- model frames (OpenRouter-compatible chat completion JSON, copied by hand from AGF-05 fixtures) -----------
export const MODEL = 'openai/gpt-4o-mini';
export const USAGE = {
  prompt_tokens: 4,
  completion_tokens: 3,
  total_tokens: 7,
  cost: 0.000123,
};
export interface Frame {
  readonly status: number;
  readonly body: unknown;
}
const completion = (
  content: string | null,
  finish: string,
  extra: Record<string, unknown> = {},
): Frame => ({
  status: 200,
  body: {
    id: 'fixture-gen-1',
    object: 'chat.completion',
    created: 1711115037,
    model: MODEL,
    provider: 'OpenAI',
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content, ...extra },
        finish_reason: finish,
        logprobs: null,
      },
    ],
    usage: USAGE,
  },
});
export const textFrame = (answer: string): Frame => completion(answer, 'stop');
export const objectFrame = (value: unknown): Frame =>
  completion(JSON.stringify(value), 'stop');
export const callsFrame = (
  ...batch: [id: string, name: string, args: string][]
): Frame =>
  completion(null, 'tool_calls', {
    tool_calls: batch.map(([id, name, args]) => ({
      id,
      type: 'function',
      function: { name, arguments: args },
    })),
  });
export const errorFrame = (
  status: number,
  message = 'fixture error',
): Frame => ({
  status,
  body: { error: { message, code: status } },
});

// ---- (b) the modeled Usage/lane port -------------------------------------------------------------------------
export const COMPATIBLE: FinancialDisposition = {
  kind: 'settled-compatible',
  acknowledged: true,
};
export const NOT_SENT: FinancialDisposition = {
  kind: 'not-sent',
  acknowledged: true,
};

/** Defaults mirror the AGF-05 fixture policy, with a deadline long enough for a durable run. */
export function defaultPolicy(
  over: Partial<GenerationPolicy> = {},
): GenerationPolicy {
  return {
    deadlineAt: Date.now() + 10 * 60_000,
    marginMs: 50,
    attemptCapMs: 30_000,
    maxLogicalAttempts: 8,
    maxPhysicalOrdinals: 8,
    quantityCeiling: 1_000_000,
    quantityPerAttempt: 1000,
    cleanupMs: 1000,
    ...over,
  };
}

interface AttemptRecord {
  readonly ref: AttemptRef;
  readonly lease: string;
  reserved: boolean;
  authorized: boolean;
  settled: boolean;
}
interface Operation {
  readonly operationId: string;
  readonly taskId: string;
  readonly executor: Required<LaneExecutor>;
  readonly policy: GenerationPolicy;
  closed: boolean;
  logical: number;
  physical: number;
  quantity: number;
  inFlight: string | undefined;
  sticky: string | undefined;
  readonly attempts: Map<string, AttemptRecord>;
  readonly closeReasons: string[];
}
/** A read-only copy of an operation record for assertions. */
export interface OperationView {
  readonly operationId: string;
  readonly taskId: string;
  readonly executor: Required<LaneExecutor>;
  readonly closed: boolean;
  readonly logical: number;
  readonly physical: number;
  readonly quantity: number;
  readonly inFlight: string | undefined;
  readonly sticky: string | undefined;
  readonly closeReasons: readonly string[];
  readonly attempts: readonly {
    readonly logicalAttemptId: string;
    readonly reserved: boolean;
    readonly authorized: boolean;
    readonly settled: boolean;
  }[];
}

/** Per-gate counters (live object; read after each case). */
export interface Counters {
  opens: number;
  existingOpens: number;
  binds: number;
  bound: number;
  bindDenied: number;
  /** Successful reservations only: zero for a refused identity. */
  reservations: number;
  reserveDenied: number;
  authorizes: number;
  authorizeDenied: number;
  settles: number;
  settlesAfterClose: number;
  settleRefused: number;
  closes: number;
  /** Any call refused for a mismatched, empty or incomplete executor identity. */
  executorRefusals: number;
  modelPosts: number;
  unexpectedModelCalls: number;
  toolReads: number;
  toolWrites: number;
  commits: number;
  readbacks: number;
  /** Held replies whose client had gone (killed Worker) when released. */
  abandonedReplies: number;
}

export interface EditRecord {
  label: string;
  revision: number;
}
export interface CommitEntry {
  readonly seq: number;
  readonly intentId: string;
  readonly recordId: string;
  readonly expectedRevision: number;
  readonly label: string;
  readonly revision: number;
  readonly executor: LaneExecutor | undefined;
}
export type ReadbackMode = 'known' | 'indeterminate';

export interface FixtureServerOptions {
  /** Evaluated at each open; the policy is recorded in the operation and is immutable thereafter. */
  readonly policy?: () => GenerationPolicy;
  /** Editable records (default: `doc-1`, label `Old label`, revision 3). */
  readonly records?: ReadonlyMap<string, EditRecord>;
}

export interface FixtureServer {
  /** `http://127.0.0.1:<port>` */
  readonly url: string;
  readonly port: number;
  /** OpenRouter provider base URL (`.../api/v1`). */
  readonly baseURL: string;
  readonly counters: Counters;
  readonly barriers: { readonly B1: Barrier; readonly B2: Barrier };
  /** The mutating slot's commit log, in order. */
  readonly commitLog: readonly CommitEntry[];
  /** Parsed POST bodies of the model endpoint, in order, with the `x-logical-attempt-id` header if sent. */
  readonly modelRequests: readonly {
    readonly body: unknown;
    readonly logicalAttemptId: string | undefined;
  }[];
  readonly records: ReadonlyMap<string, EditRecord>;
  /** Appends scripted model frames (consumed in order; an exhausted script yields a 500 and a counter). */
  script(...frames: Frame[]): void;
  scriptRemaining(): number;
  /** Parks the reply of a tool endpoint on a barrier (defaults: read to B1, write to B2); `undefined` clears. */
  holdReply(endpoint: ToolEndpoint, barrier: BarrierName | undefined): void;
  setReadbackMode(mode: ReadbackMode): void;
  operation(taskId: string): OperationView | undefined;
  stop(): Promise<void>;
}

type Body = { readonly [key: string]: unknown };
const str = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;
const num = (value: unknown): number | undefined =>
  typeof value === 'number' ? value : undefined;
const asBody = (value: unknown): Body =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Body)
    : {};

function readJson(request: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new Error('BODY_TOO_LARGE'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text === '' ? {} : JSON.parse(text));
      } catch (error) {
        reject(error);
      }
    });
    request.on('error', reject);
  });
}

export async function startFixtureServer(
  options: FixtureServerOptions = {},
): Promise<FixtureServer> {
  const policyAtOpen = options.policy ?? (() => defaultPolicy());
  const records = new Map<string, EditRecord>(
    [
      ...(options.records ??
        new Map([['doc-1', { label: 'Old label', revision: 3 }]])),
    ].map(([id, r]) => [id, { ...r }]),
  );
  const counters: Counters = {
    opens: 0,
    existingOpens: 0,
    binds: 0,
    bound: 0,
    bindDenied: 0,
    reservations: 0,
    reserveDenied: 0,
    authorizes: 0,
    authorizeDenied: 0,
    settles: 0,
    settlesAfterClose: 0,
    settleRefused: 0,
    closes: 0,
    executorRefusals: 0,
    modelPosts: 0,
    unexpectedModelCalls: 0,
    toolReads: 0,
    toolWrites: 0,
    commits: 0,
    readbacks: 0,
    abandonedReplies: 0,
  };
  const barriers = { B1: new Barrier(), B2: new Barrier() };
  const holds: {
    read: BarrierName | undefined;
    write: BarrierName | undefined;
  } = { read: 'B1', write: 'B2' };
  let readbackMode: ReadbackMode = 'known';
  const operations = new Map<string, Operation>(); // by operationId
  const byTask = new Map<string, Operation>();
  const commitLog: CommitEntry[] = [];
  const slot: { intentId: string | undefined } = { intentId: undefined };
  const frames: Frame[] = [];
  const modelRequests: {
    body: unknown;
    logicalAttemptId: string | undefined;
  }[] = [];

  // Exact-Run fencing: all three fields present, non-empty and equal to the binding recorded at open.
  const executorOf = (value: unknown): Required<LaneExecutor> | undefined => {
    const b = asBody(value);
    const namespace = str(b['namespace']);
    const workflowId = str(b['workflowId']);
    const runId = str(b['runId']);
    if (!namespace || !workflowId || !runId) {
      return undefined;
    }
    return { namespace, workflowId, runId };
  };
  const fenced = (
    operation: Operation | undefined,
    value: unknown,
  ): operation is Operation => {
    const executor = executorOf(value);
    const ok =
      operation !== undefined &&
      executor !== undefined &&
      executor.namespace === operation.executor.namespace &&
      executor.workflowId === operation.executor.workflowId &&
      executor.runId === operation.executor.runId;
    if (!ok) {
      counters.executorRefusals += 1;
    }
    return ok;
  };
  const attemptOf = (
    operation: Operation,
    value: unknown,
  ): AttemptRecord | undefined => {
    const a = asBody(value);
    const id = str(a['logicalAttemptId']);
    const found = id === undefined ? undefined : operation.attempts.get(id);
    return found !== undefined &&
      a['taskId'] === operation.operationId && // the lane's AttemptRef.taskId is the operationId
      a['logicalOrdinal'] === found.ref.logicalOrdinal &&
      a['physicalOrdinal'] === found.ref.physicalOrdinal
      ? found
      : undefined;
  };

  // Every transition below is SYNCHRONOUS: the HTTP handler reads the whole body first, so each transition is one
  // serialized atomic step on the single event loop (port contract items 1 and 3).
  const usage: Record<string, (b: Body) => unknown> = {
    open(b) {
      const taskId = str(b['taskId']);
      const executor = executorOf(b['executor']);
      if (!taskId || executor === undefined) {
        counters.executorRefusals += 1;
        return { kind: 'denied', noEffect: true } satisfies OpenResult;
      }
      const existing = byTask.get(taskId);
      if (existing !== undefined) {
        counters.existingOpens += 1;
        return {
          kind: 'existing',
          operationId: existing.operationId,
        } satisfies OpenResult;
      }
      const operation: Operation = {
        operationId: `op:${taskId}`,
        taskId,
        executor,
        policy: policyAtOpen(),
        closed: false,
        logical: 0,
        physical: 0,
        quantity: 0,
        inFlight: undefined,
        sticky: undefined,
        attempts: new Map(),
        closeReasons: [],
      };
      operations.set(operation.operationId, operation);
      byTask.set(taskId, operation);
      counters.opens += 1;
      return {
        kind: 'opened',
        operationId: operation.operationId,
      } satisfies OpenResult;
    },
    inspect(b) {
      const operation = byTask.get(str(b['taskId']) ?? '');
      return operation === undefined
        ? null
        : operation.closed
          ? 'closed'
          : 'open';
    },
    bind(b): LaneBinding {
      counters.binds += 1;
      const operation = operations.get(str(b['operationId']) ?? '');
      const logicalAttemptId = str(b['logicalAttemptId']);
      const deny = (
        reason: Extract<LaneBinding, { kind: 'denied' }>['reason'],
      ): LaneBinding => {
        counters.bindDenied += 1;
        return { kind: 'denied', reason };
      };
      if (!fenced(operation, b['executor'])) {
        return deny('executor');
      }
      if (!logicalAttemptId) {
        return deny('duplicate');
      }
      if (operation.closed) {
        return deny('closed');
      }
      if (operation.sticky !== undefined) {
        return deny('sticky-stop');
      }
      if (operation.inFlight !== undefined) {
        return deny('in-flight');
      }
      if (operation.attempts.has(logicalAttemptId)) {
        return deny('duplicate');
      }
      const { policy } = operation;
      if (
        operation.logical >= policy.maxLogicalAttempts ||
        operation.physical >= policy.maxPhysicalOrdinals ||
        operation.quantity >= policy.quantityCeiling
      ) {
        return deny('limit');
      }
      operation.logical += 1;
      operation.physical += 1;
      const lease = `lease-${operation.operationId}-${operation.logical}`;
      operation.attempts.set(logicalAttemptId, {
        ref: {
          taskId: operation.taskId,
          logicalAttemptId,
          logicalOrdinal: operation.logical,
          physicalOrdinal: operation.physical,
        },
        lease,
        reserved: false,
        authorized: false,
        settled: false,
      });
      operation.inFlight = logicalAttemptId;
      counters.bound += 1;
      return {
        kind: 'bound',
        policy,
        logicalOrdinal: operation.logical,
        physicalOrdinal: operation.physical,
        quantity: operation.quantity,
        lease,
      };
    },
    reserve(b) {
      const operation = byTask.get(str(b['taskId']) ?? '');
      const attempt = fenced(operation, b['executor'])
        ? attemptOf(operation, b['attempt'])
        : undefined;
      if (
        attempt === undefined ||
        operation === undefined ||
        operation.inFlight !== attempt.ref.logicalAttemptId ||
        attempt.reserved
      ) {
        counters.reserveDenied += 1;
        return 'denied';
      }
      attempt.reserved = true;
      counters.reservations += 1;
      return 'reserved';
    },
    authorize(b) {
      counters.authorizes += 1;
      const operation = byTask.get(str(b['taskId']) ?? '');
      const attempt = fenced(operation, b['executor'])
        ? attemptOf(operation, b['attempt'])
        : undefined;
      // One-use per AttemptRef: a repeat is `denied`, never `authorized` again.
      if (
        attempt === undefined ||
        !attempt.reserved ||
        attempt.authorized ||
        attempt.settled
      ) {
        counters.authorizeDenied += 1;
        return 'denied';
      }
      attempt.authorized = true;
      return 'authorized';
    },
    settle(b): SettlementResult {
      counters.settles += 1;
      const operation = byTask.get(str(b['taskId']) ?? '');
      const lease = asBody(b['attempt'])['lease'];
      const attempt = fenced(operation, b['executor'])
        ? attemptOf(operation, b['attempt'])
        : undefined;
      const observation = asBody(
        b['observation'],
      ) as unknown as LaneObservation;
      // Lease fencing by exact executor AND lease; a stale or foreign lease records nothing.
      if (
        operation === undefined ||
        attempt === undefined ||
        attempt.lease !== lease ||
        attempt.settled
      ) {
        counters.settleRefused += 1;
        return { kind: 'ack-unknown' };
      }
      // Item 10: accepted after closeTask, so attributable expense is never left unsettled.
      if (operation.closed) {
        counters.settlesAfterClose += 1;
      }
      attempt.settled = true;
      if (operation.inFlight === attempt.ref.logicalAttemptId) {
        operation.inFlight = undefined;
      }
      if (observation.quantity.state === 'known') {
        operation.quantity += observation.quantity.value;
      }
      let result: FinancialDisposition;
      if (!observation.sent) {
        result = NOT_SENT;
      } else if (observation.cleanup !== 'confirmed') {
        result = { kind: 'unresolved', reason: 'cleanup-unconfirmed' };
      } else if (observation.quantity.state !== 'known') {
        result = { kind: 'settled-held', reason: 'missing-metering' };
      } else {
        result = COMPATIBLE;
      }
      // Sticky stops are derived here, from the settled observation (contract item 6).
      const stop =
        observation.stop ??
        (observation.sent && observation.quantity.state !== 'known'
          ? 'quantity-invalid'
          : undefined) ??
        (observation.sent && observation.cleanup !== 'confirmed'
          ? 'cleanup-unconfirmed'
          : undefined) ??
        (attempt.authorized && !observation.sent
          ? 'authorized-not-sent'
          : undefined);
      if (stop !== undefined) {
        operation.sticky ??= stop;
      }
      return result;
    },
    close(b) {
      const operation = byTask.get(str(b['taskId']) ?? '');
      if (!fenced(operation, b['executor'])) {
        return 'conflict';
      }
      counters.closes += 1;
      operation.closeReasons.push(str(b['reason']) ?? '');
      operation.closed = true;
      return 'closed';
    },
  };

  const tools: Record<string, (b: Body) => Promise<unknown>> = {
    async read(b) {
      counters.toolReads += 1;
      const id = str(b['recordId']) ?? '';
      const record = records.get(id);
      const result =
        record === undefined
          ? { state: 'not-available' }
          : { state: 'ok', recordId: id, ...record };
      if (holds.read !== undefined) {
        await barriers[holds.read].hold();
      }
      return result;
    },
    async write(b) {
      counters.toolWrites += 1;
      const intentId = str(b['intentId']) ?? '';
      const recordId = str(b['recordId']) ?? '';
      const expectedRevision = num(b['expectedRevision']);
      const label = str(b['label']);
      const record = records.get(recordId);
      let result: unknown;
      if (
        !intentId ||
        expectedRevision === undefined ||
        label === undefined ||
        record === undefined
      ) {
        result = { state: 'rejected', code: 'invalid' };
      } else if (slot.intentId !== undefined && slot.intentId !== intentId) {
        result = { state: 'rejected', code: 'slot-bound' }; // one committed-write slot
      } else if (slot.intentId === intentId) {
        result = {
          state: 'applied',
          replayed: true,
          recordId,
          revision: record.revision,
          label: record.label,
        };
      } else if (record.revision !== expectedRevision) {
        result = { state: 'rejected', code: 'revision-conflict' };
      } else {
        record.label = label;
        record.revision += 1;
        slot.intentId = intentId;
        counters.commits += 1;
        const rawExecutor = b['executor'];
        commitLog.push({
          seq: commitLog.length + 1,
          intentId,
          recordId,
          expectedRevision,
          label,
          revision: record.revision,
          executor: rawExecutor === undefined ? undefined : asBody(rawExecutor),
        });
        result = {
          state: 'applied',
          replayed: false,
          recordId,
          revision: record.revision,
          label,
        };
      }
      // The commit is already durable here: a held (B2) reply models "committed, acknowledgement not yet seen".
      if (holds.write !== undefined) {
        await barriers[holds.write].hold();
      }
      return result;
    },
    async readback(b) {
      counters.readbacks += 1;
      const intentId = str(b['intentId']) ?? '';
      if (readbackMode === 'indeterminate') {
        return { state: 'unknown' };
      }
      const entry = commitLog.find((e) => e.intentId === intentId);
      return entry === undefined
        ? { state: 'absent' }
        : {
            state: 'applied',
            recordId: entry.recordId,
            revision: entry.revision,
            label: entry.label,
          };
    },
  };

  const send = (
    res: http.ServerResponse,
    status: number,
    body: unknown,
  ): void => {
    if (res.destroyed || res.writableEnded) {
      counters.abandonedReplies += 1;
      return;
    }
    res
      .writeHead(status, { 'content-type': 'application/json' })
      .end(JSON.stringify(body));
  };

  const server = http.createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (req.method !== 'POST') {
          return send(res, 405, { error: 'method' });
        }
        const body = asBody(await readJson(req));
        const [, group, name] = url.pathname.split('/');
        if (
          group === 'usage' &&
          name !== undefined &&
          Object.hasOwn(usage, name)
        ) {
          return send(res, 200, { result: usage[name]?.(body) });
        }
        if (
          group === 'tool' &&
          name !== undefined &&
          Object.hasOwn(tools, name)
        ) {
          return send(res, 200, { result: await tools[name]?.(body) });
        }
        if (url.pathname.endsWith('/chat/completions')) {
          counters.modelPosts += 1;
          const header = req.headers['x-logical-attempt-id'];
          modelRequests.push({
            body,
            logicalAttemptId: typeof header === 'string' ? header : undefined,
          });
          const frame = frames.shift();
          if (frame === undefined) {
            counters.unexpectedModelCalls += 1;
            return send(res, 500, {
              error: { message: 'UNEXPECTED_FIXTURE_CALL', code: 500 },
            });
          }
          return send(res, frame.status, frame.body);
        }
        return send(res, 404, { error: 'route' });
      } catch {
        return send(res, 400, { error: 'bad-request' });
      }
    })();
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve); // loopback only, random port
  });
  const address = server.address() as AddressInfo;
  if (address.address !== '127.0.0.1') {
    throw new Error('FIXTURE_SERVER_NOT_LOOPBACK');
  }
  const url = `http://127.0.0.1:${address.port}`;

  return {
    url,
    port: address.port,
    baseURL: `${url}/api/v1`,
    counters,
    barriers,
    commitLog,
    modelRequests,
    records,
    script: (...more) => void frames.push(...more),
    scriptRemaining: () => frames.length,
    holdReply: (endpoint, barrier) => void (holds[endpoint] = barrier),
    setReadbackMode: (mode) => void (readbackMode = mode),
    operation(taskId) {
      const o = byTask.get(taskId);
      return o === undefined
        ? undefined
        : {
            operationId: o.operationId,
            taskId: o.taskId,
            executor: { ...o.executor },
            closed: o.closed,
            logical: o.logical,
            physical: o.physical,
            quantity: o.quantity,
            inFlight: o.inFlight,
            sticky: o.sticky,
            closeReasons: [...o.closeReasons],
            attempts: [...o.attempts.values()].map((a) => ({
              logicalAttemptId: a.ref.logicalAttemptId,
              reserved: a.reserved,
              authorized: a.authorized,
              settled: a.settled,
            })),
          };
    },
    async stop() {
      barriers.B1.release();
      barriers.B2.release();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

// ---- the Usage client the Activities call (the lane's ports over HTTP) ---------------------------------------
/** What the fixture's Usage reports for an open; production Usage reports its own open result. */
export type OpenResult =
  | { readonly kind: 'opened'; readonly operationId?: string }
  | { readonly kind: 'existing'; readonly operationId?: string }
  | { readonly kind: 'open-conflict'; readonly operationId?: string }
  | { readonly kind: 'open-unconfirmed' }
  | { readonly kind: 'denied'; readonly noEffect: boolean };

/**
 * The fixture's Usage client: the owner's open, inspect and close, plus the step ports the lane calls.
 * The caller adds `clock`, `selectTools`, `outputSpec`, `invokeNative`.
 */
export type UsagePorts = Pick<
  StepOperationPorts<unknown, unknown, unknown, unknown>,
  'reserveAttempt' | 'authorizeDispatch' | 'bindStep' | 'settleAttempt'
> & {
  openTask(): Promise<OpenResult>;
  inspectTask(): Promise<string | undefined>;
  closeTask(reason: string): Promise<'closed' | 'conflict' | 'unknown'>;
};

/**
 * Ports for one task over `baseUrl`. Every call carries the executor the Activity derived from its own
 * `Context.current().info`; the server compares it with the exact-Run binding recorded at open. A transport
 * failure maps to `unknown`/`open-unconfirmed`/`ack-unknown`, never to success.
 */
export function createUsagePorts(
  baseUrl: string,
  taskId: string,
  executor: LaneExecutor,
): UsagePorts {
  const call = async (
    name: string,
    body: Record<string, unknown>,
  ): Promise<unknown> => {
    try {
      const response = await fetch(`${baseUrl}/usage/${name}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ taskId, executor, ...body }),
      });
      if (!response.ok) {
        return undefined;
      }
      return asBody(await response.json())['result'];
    } catch {
      return undefined;
    }
  };
  const oneOf = <T extends string>(
    value: unknown,
    allowed: readonly T[],
    fallback: T,
  ): T => allowed.find((candidate) => candidate === value) ?? fallback;
  return {
    async openTask() {
      const result = await call('open', {});
      const kind = asBody(result)['kind'];
      return kind === undefined
        ? { kind: 'open-unconfirmed' }
        : (result as OpenResult);
    },
    async inspectTask() {
      const result = await call('inspect', {});
      return typeof result === 'string' ? result : undefined;
    },
    reserveAttempt: async (attempt) =>
      oneOf(
        await call('reserve', { attempt }),
        ['reserved', 'denied', 'unknown'] as const,
        'unknown',
      ),
    authorizeDispatch: async (attempt) =>
      oneOf(
        await call('authorize', { attempt }),
        ['authorized', 'denied', 'unknown'] as const,
        'unknown',
      ),
    closeTask: async (reason) =>
      oneOf(
        await call('close', { reason }),
        ['closed', 'conflict', 'unknown'] as const,
        'unknown',
      ),
    async bindStep(operationId, bindExecutor, logicalAttemptId) {
      // The lane's own executor argument is what is fenced (it must equal the client's in a correct caller).
      const result = await call('bind', {
        operationId,
        logicalAttemptId,
        executor: bindExecutor,
      });
      const kind = asBody(result)['kind'];
      return kind === 'bound' || kind === 'denied'
        ? (result as LaneBinding)
        : { kind: 'unknown' };
    },
    async settleAttempt(attempt: LaneAttempt, observation: LaneObservation) {
      const result = await call('settle', { attempt, observation });
      return asBody(result)['kind'] === undefined
        ? { kind: 'ack-unknown' }
        : (result as SettlementResult);
    },
  };
}

// ---- tool slot client (the Activities' tool bindings call these) ---------------------------------------------
export type ToolName = 'read' | 'write' | 'readback';
/** POSTs to a fixture tool endpoint. Rejects on transport failure or non-2xx (the caller decides the effect). */
export async function callFixtureTool(
  baseUrl: string,
  name: ToolName,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  const response = await fetch(`${baseUrl}/tool/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    ...(signal === undefined ? {} : { signal }),
  });
  if (!response.ok) {
    throw new Error(`FIXTURE_TOOL_HTTP_${response.status}`);
  }
  return asBody(await response.json())['result'];
}
