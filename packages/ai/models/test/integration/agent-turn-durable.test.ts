// AGF-06 T03 (E1-B durable specimen): the shared harness plus gates D1 and D2. Part B appends D3-D8 below the marker.
// Run only through `TEMPORAL_CLI=<abs path> pnpm --filter @offscreen/models test:agent-durable` (loopback-only network
// namespace, environment limited to TEMPORAL_CLI and NODE_TEST_*). Synthetic Usage only: not money evidence.
// The AGF-05 fixtures are NOT imported (M4): their `requireOffline` rejects TEMPORAL_CLI and replaces `fetch`.
import assert from 'node:assert/strict';
import { fork, type ChildProcess } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  Client,
  WorkflowFailedError,
  WorkflowIdReusePolicy,
  type WorkflowHandle,
} from '@temporalio/client';
import { Worker, bundleWorkflowCode } from '@temporalio/worker';
import { runTurn } from '@offscreen/agents/turn';
import type {
  StepObservation,
  StepRequest,
  ToolOutcome,
  TurnOutcome,
  TurnPorts,
} from '@offscreen/agents/turn';
import {
  describeAgent,
  executorFromActivityInfo,
} from './durable/activities.ts';
import type { AgentSpec } from './durable/activities.ts';
import type {
  AgentTurnInput,
  AgentTurnResult,
} from './durable/agent-turn.workflow.ts';
import {
  assertDurableIsolation,
  callsFrame,
  errorFrame,
  startEphemeralTemporal,
  startFixtureServer,
  createUsagePorts,
  textFrame,
  USAGE,
  type EphemeralTemporal,
  type Frame,
  type FixtureServer,
} from './durable/fixture-server.ts';

const DURABLE_DIR = path.resolve(import.meta.dirname, 'durable');
export const WORKFLOW_FILE = path.join(DURABLE_DIR, 'agent-turn.workflow.ts');
export const NODE_IMPORT_FILE = path.join(
  DURABLE_DIR,
  'node-import.workflow.ts',
);
export const REORDERED_FILE = path.join(DURABLE_DIR, 'reordered.workflow.ts');
const WORKER_FILE = path.join(DURABLE_DIR, 'worker.ts');

// ---- harness state and the cleanup guarantee -----------------------------------------------------------------
const children = new Set<ChildProcess>();
const fixtures = new Set<FixtureServer>();
let temporal: EphemeralTemporal | undefined;
let client: Client | undefined;
let scratch: string | undefined;
let counter = 0;
const uid = (prefix: string): string =>
  `${prefix}-${process.pid}-${(counter += 1)}`;

/** Last-resort synchronous kill so a crashed or timed-out run leaves no Worker behind. */
process.on('exit', () => {
  for (const child of children) {
    child.kill('SIGKILL');
  }
});

export const server = (): EphemeralTemporal => {
  if (temporal === undefined) {
    throw new Error('HARNESS_NOT_STARTED');
  }
  return temporal;
};
export const temporalClient = (): Client => {
  if (client === undefined) {
    throw new Error('HARNESS_NOT_STARTED');
  }
  return client;
};
export const scratchDir = (): string => {
  if (scratch === undefined) {
    throw new Error('HARNESS_NOT_STARTED');
  }
  return scratch;
};

/** A fresh fixture server (own counters, barriers and script); stopped by `after` even when the test fails. */
export async function newFixture(
  options: Parameters<typeof startFixtureServer>[0] = {},
): Promise<FixtureServer> {
  const fixture = await startFixtureServer(options);
  fixtures.add(fixture);
  return fixture;
}

// ---- bundling ------------------------------------------------------------------------------------------------
const bundles = new Map<string, Promise<{ code: string }>>();
/** Bundles a Workflow file once per process (no plugin). */
export const bundleOf = (workflowsPath: string): Promise<{ code: string }> => {
  let bundle = bundles.get(workflowsPath);
  if (bundle === undefined) {
    bundle = bundleWorkflowCode({ workflowsPath });
    bundles.set(workflowsPath, bundle);
  }
  return bundle;
};
/** Writes the bundle to the scratch directory and returns its path (for `AGENT_WORKER_BUNDLE`). */
export async function bundlePath(
  workflowsPath: string = WORKFLOW_FILE,
): Promise<string> {
  const file = path.join(
    scratchDir(),
    `${path.basename(workflowsPath, '.ts')}.bundle.js`,
  );
  if (!existsSync(file)) {
    writeFileSync(file, (await bundleOf(workflowsPath)).code);
  }
  return file;
}

// ---- worker children -----------------------------------------------------------------------------------------
export interface WorkerChild {
  readonly identity: string;
  readonly child: ChildProcess;
  /** Every IPC message received so far, in order. */
  readonly messages: Record<string, unknown>[];
  /** Resolves when a message of `type` has arrived (already received counts); rejects after `timeoutMs`. */
  waitFor(type: string, timeoutMs?: number): Promise<Record<string, unknown>>;
  /** Sends `shutdown`, then resolves once the child has reported `draining` (polling stopped). */
  requestShutdown(timeoutMs?: number): Promise<void>;
  /** Resolves once the child has exited cleanly after its in-flight Activities finished. */
  exited(timeoutMs?: number): Promise<number | null>;
  /** Graceful: shutdown, `draining`, `stopped`, exit. */
  shutdown(timeoutMs?: number): Promise<void>;
  /** SIGKILL and await exit. */
  kill(): Promise<void>;
}
export interface WorkerOptions {
  readonly identity: string;
  readonly taskQueue: string;
  readonly fixtureUrl: string;
  /** Path of a pre-bundled workflow file (see `bundlePath`); default is the source workflow via `workflowsPath`. */
  readonly bundle?: string;
  readonly workflowsPath?: string;
  readonly graceMs?: number;
  /** TEST ONLY: the readback Activity throws. */
  readonly failReadback?: boolean;
}

/** Forks a Worker child (identity A/B), waits for `ready`. The child is tracked for cleanup. */
export async function forkWorker(options: WorkerOptions): Promise<WorkerChild> {
  const env: Record<string, string> = {
    AGENT_WORKER_IDENTITY: options.identity,
    AGENT_WORKER_TASK_QUEUE: options.taskQueue,
    AGENT_WORKER_ADDRESS: server().address,
    AGENT_WORKER_NAMESPACE: server().namespace,
    AGENT_WORKER_FIXTURE_URL: options.fixtureUrl,
    ...(options.bundle === undefined
      ? {}
      : { AGENT_WORKER_BUNDLE: options.bundle }),
    ...(options.workflowsPath === undefined
      ? {}
      : { AGENT_WORKER_WORKFLOWS: options.workflowsPath }),
    ...(options.graceMs === undefined
      ? {}
      : { AGENT_WORKER_GRACE_MS: String(options.graceMs) }),
    ...(options.failReadback === true
      ? { AGENT_WORKER_FAIL_READBACK: '1' }
      : {}),
  };
  const child = fork(WORKER_FILE, [], {
    env,
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  children.add(child);
  const messages: Record<string, unknown>[] = [];
  const listeners: (() => void)[] = [];
  let exitCode: number | null | undefined;
  let exitSignal: NodeJS.Signals | null = null;
  child.on('message', (message) => {
    messages.push(message as Record<string, unknown>);
    for (const listener of [...listeners]) {
      listener();
    }
  });
  child.on('exit', (code, signal) => {
    exitCode = code;
    exitSignal = signal;
    children.delete(child);
    for (const listener of [...listeners]) {
      listener();
    }
  });
  const wait = <T>(
    probe: () => T | undefined,
    what: string,
    timeoutMs: number,
  ): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const check = (): boolean => {
        const found = probe();
        if (found === undefined) {
          return false;
        }
        cleanup();
        resolve(found);
        return true;
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`WORKER_${options.identity}_TIMEOUT_${what}`));
      }, timeoutMs);
      const cleanup = (): void => {
        clearTimeout(timer);
        const at = listeners.indexOf(check as () => void);
        if (at >= 0) {
          listeners.splice(at, 1);
        }
      };
      if (!check()) {
        listeners.push(check as () => void);
      }
    });
  const worker: WorkerChild = {
    identity: options.identity,
    child,
    messages,
    waitFor: (type, timeoutMs = 60_000) =>
      wait(
        () => {
          const found = messages.find((m) => m['type'] === type);
          if (found !== undefined) {
            return found;
          }
          if (exitCode !== undefined || exitSignal !== null) {
            throw new Error(`WORKER_${options.identity}_EXITED_BEFORE_${type}`);
          }
          return undefined;
        },
        type,
        timeoutMs,
      ),
    async requestShutdown(timeoutMs = 60_000) {
      child.send({ type: 'shutdown' });
      await worker.waitFor('draining', timeoutMs);
    },
    exited: (timeoutMs = 120_000) =>
      wait(
        () =>
          exitCode !== undefined || exitSignal !== null
            ? (exitCode ?? null)
            : undefined,
        'exit',
        timeoutMs,
      ),
    async shutdown(timeoutMs = 120_000) {
      await worker.requestShutdown(timeoutMs);
      await worker.waitFor('stopped', timeoutMs);
      await worker.exited(timeoutMs);
    },
    async kill() {
      if (exitCode === undefined && exitSignal === null) {
        child.kill('SIGKILL');
      }
      await worker.exited(30_000);
    },
  };
  await worker.waitFor('ready');
  return worker;
}

// ---- workflow input, start, result ---------------------------------------------------------------------------
export interface TurnIds {
  readonly taskId: string;
  readonly runId: string;
  readonly turnId: string;
}
export const newIds = (): TurnIds => ({
  taskId: uid('task'),
  runId: uid('run'),
  turnId: uid('turn'),
});

export const RESEARCH_SPEC: AgentSpec = { kind: 'research' };
export const EDITING_SPEC: AgentSpec = { kind: 'editing' };

/** Builds a validated Workflow input; manifest and instructions come from the real `assembleAgent` path. */
export async function turnInput(
  agent: AgentSpec,
  ids: TurnIds = newIds(),
  over: Partial<AgentTurnInput> = {},
): Promise<AgentTurnInput> {
  const { manifest, instructions } = await describeAgent(agent, ids.taskId);
  return {
    agent,
    manifest,
    instructions,
    ...ids,
    mission: 'Answer the question.',
    userInput: 'What do A and B say?',
    scopeRef: 'scope-1',
    deadlineMs: 120_000,
    ...over,
  };
}

export interface StartedTurn {
  readonly handle: WorkflowHandle;
  readonly workflowId: string;
  readonly taskQueue: string;
}
export async function startTurn(
  input: AgentTurnInput,
  taskQueue: string,
  workflowId: string = uid('wf'),
): Promise<StartedTurn> {
  const handle = await temporalClient().workflow.start('agentTurnWorkflow', {
    taskQueue,
    workflowId,
    args: [input],
    workflowExecutionTimeout: '4 minutes',
  });
  return { handle, workflowId, taskQueue };
}
export const resultOf = (started: StartedTurn): Promise<AgentTurnResult> =>
  started.handle.result() as Promise<AgentTurnResult>;

/** Start, await the result, return both (history stays available through the handle). */
export async function runTurnWorkflow(
  input: AgentTurnInput,
  taskQueue: string,
): Promise<{ started: StartedTurn; result: AgentTurnResult }> {
  const started = await startTurn(input, taskQueue);
  return { started, result: await resultOf(started) };
}
export const cancelTurn = async (started: StartedTurn): Promise<void> =>
  void (await started.handle.cancel());
export const terminateTurn = async (
  started: StartedTurn,
  reason = 'test',
): Promise<void> => void (await started.handle.terminate(reason));
export { WorkflowFailedError };

// ---- history: fetch, summarize, decode -----------------------------------------------------------------------
type History = Awaited<ReturnType<WorkflowHandle['fetchHistory']>>;
type HistoryEvent = NonNullable<History['events']>[number];
export const fetchHistory = (handle: WorkflowHandle): Promise<History> =>
  handle.fetchHistory();

const attributesKey = (event: HistoryEvent): string =>
  Object.keys(event).find(
    (key) =>
      key.endsWith('EventAttributes') &&
      (event as Record<string, unknown>)[key] != null,
  ) ?? 'unknown';
/** `activityTaskScheduledEventAttributes` -> `ActivityTaskScheduled`. */
export const eventName = (event: HistoryEvent): string => {
  const key = attributesKey(event).replace(/EventAttributes$/, '');
  return key.charAt(0).toUpperCase() + key.slice(1);
};
type Attributes = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export const attributesOf = (event: HistoryEvent): Attributes =>
  ((event as Record<string, unknown>)[attributesKey(event)] ??
    {}) as Attributes;

/** Decodes the first JSON payload of a Temporal `Payloads` / `Payload` value. */
export function decodePayloads(payloads: unknown): unknown[] {
  const list = ((
    payloads as { payloads?: { data?: Uint8Array | null }[] } | null | undefined
  )?.payloads ?? []) as { data?: Uint8Array | null }[];
  return list.map((p) =>
    p.data == null
      ? undefined
      : JSON.parse(Buffer.from(p.data).toString('utf8')),
  );
}

export interface HistorySummary {
  readonly counts: Readonly<Record<string, number>>;
  readonly types: readonly string[];
  readonly scheduled: readonly {
    readonly eventId: number;
    readonly activity: string;
  }[];
  /** Identity on every WorkflowTaskStarted, in order. */
  readonly workflowTaskIdentities: readonly string[];
  /** Identity of the Worker that started each Activity, by activity type, in order. */
  readonly activityStarted: readonly {
    readonly activity: string;
    readonly identity: string;
    readonly attempt: number;
  }[];
  readonly timedOut: readonly {
    readonly activity: string;
    readonly timeoutType: unknown;
    readonly attempt: number;
  }[];
  readonly bytes: number;
}

/** Counts of the events the gates assert on, plus per-activity identities. Events are matched by attribute shape. */
export function summarizeHistory(history: History): HistorySummary {
  const events = history.events ?? [];
  const counts: Record<string, number> = {};
  const scheduled: { eventId: number; activity: string }[] = [];
  const activityOf = new Map<number, string>(); // scheduledEventId -> activity type
  const workflowTaskIdentities: string[] = [];
  const activityStarted: {
    activity: string;
    identity: string;
    attempt: number;
  }[] = [];
  const timedOut: {
    activity: string;
    timeoutType: unknown;
    attempt: number;
  }[] = [];
  const startedAttempt = new Map<number, number>();
  for (const event of events) {
    const name = eventName(event);
    counts[name] = (counts[name] ?? 0) + 1;
    const a = attributesOf(event);
    const id = Number(event.eventId);
    if (name === 'ActivityTaskScheduled') {
      const activity = String(a['activityType']?.name);
      scheduled.push({ eventId: id, activity });
      activityOf.set(id, activity);
    } else if (name === 'ActivityTaskStarted') {
      const activity =
        activityOf.get(Number(a['scheduledEventId'])) ?? 'unknown';
      activityStarted.push({
        activity,
        identity: String(a['identity']),
        attempt: Number(a['attempt']),
      });
      startedAttempt.set(Number(a['scheduledEventId']), Number(a['attempt']));
    } else if (name === 'ActivityTaskTimedOut') {
      const scheduledId = Number(a['scheduledEventId']);
      timedOut.push({
        activity: activityOf.get(scheduledId) ?? 'unknown',
        timeoutType: a['failure']?.timeoutFailureInfo?.timeoutType,
        attempt: startedAttempt.get(scheduledId) ?? 0,
      });
    } else if (name === 'WorkflowTaskStarted') {
      workflowTaskIdentities.push(String(a['identity']));
    }
  }
  return {
    counts,
    types: events.map(eventName),
    scheduled,
    workflowTaskIdentities,
    activityStarted,
    timedOut,
    bytes: Buffer.byteLength(JSON.stringify(history), 'utf8'),
  };
}
export const countOf = (summary: HistorySummary, name: string): number =>
  summary.counts[name] ?? 0;

/** Decoded input of every Activity scheduled for `activity`, in order. */
export function activityInputs(
  history: History,
  activity: string,
): unknown[][] {
  return (history.events ?? [])
    .filter(
      (e) =>
        eventName(e) === 'ActivityTaskScheduled' &&
        attributesOf(e)['activityType']?.name === activity,
    )
    .map((e) => decodePayloads(attributesOf(e)['input']));
}
/** Decoded result of every completed Activity of type `activity`, in completion order. */
export function activityResults(history: History, activity: string): unknown[] {
  const names = new Map<number, string>();
  const results: unknown[] = [];
  for (const event of history.events ?? []) {
    const name = eventName(event);
    const a = attributesOf(event);
    if (name === 'ActivityTaskScheduled') {
      names.set(Number(event.eventId), String(a['activityType']?.name));
    } else if (
      name === 'ActivityTaskCompleted' &&
      names.get(Number(a['scheduledEventId'])) === activity
    ) {
      results.push(decodePayloads(a['result'])[0]);
    }
  }
  return results;
}

// ---- replay --------------------------------------------------------------------------------------------------
/** Replays `history` against the bundled Workflow code; resolves on a clean replay, rejects with the ReplayError. */
export async function replayHistory(
  history: History,
  workflowsPath: string = WORKFLOW_FILE,
  workflowId = 'replay',
): Promise<void> {
  await Worker.runReplayHistory(
    { workflowBundle: await bundleOf(workflowsPath) },
    history,
    workflowId,
  );
}

// ---- in-process turn (the D2 reference execution) ------------------------------------------------------------
export interface ScriptedStep {
  readonly observation: StepObservation;
}
/** Runs the host-neutral turn core over scripted ports; returns the outcome and the recorded port traffic. */
export async function runInProcess(
  input: AgentTurnInput,
  generate: readonly StepObservation[],
  invoke: readonly ToolOutcome[],
): Promise<{
  outcome: TurnOutcome;
  requests: StepRequest[];
  calls: Parameters<TurnPorts['invokeTool']>[0][];
}> {
  const requests: StepRequest[] = [];
  const calls: Parameters<TurnPorts['invokeTool']>[0][] = [];
  const ports: TurnPorts = {
    async generateStep(request) {
      requests.push(request);
      const next = generate[requests.length - 1];
      if (next === undefined) {
        throw new Error(`unscripted generateStep #${requests.length}`);
      }
      return next;
    },
    async invokeTool(call) {
      calls.push(call);
      const next = invoke[calls.length - 1];
      if (next === undefined) {
        throw new Error(`unscripted invokeTool #${calls.length}`);
      }
      return next;
    },
    now: () => 0,
    isCancelled: () => false,
  };
  const outcome = await runTurn(
    { manifest: input.manifest, instructions: input.instructions },
    {
      taskId: input.taskId,
      runId: input.runId,
      turnId: input.turnId,
      mission: input.mission,
      userInput: input.userInput,
      scopeRef: input.scopeRef,
      limits: {
        ...(await import('@offscreen/agents/turn')).fixtureTurnLimits(100_000),
        ...input.limits,
      },
    },
    ports,
  );
  return { outcome, requests, calls };
}

/** JSON round trip: the comparison basis of M5 (drops `undefined` keys exactly as Activity serialization does). */
export const normalized = <T>(value: T): unknown =>
  JSON.parse(JSON.stringify(value));

/** Histories kept for the D4 replay gate (order of `describe` blocks is the file order). */
export const savedHistories: { d2?: History; d3?: History; d5?: History } = {};

// ---- the harness lifecycle -----------------------------------------------------------------------------------
before(async () => {
  const cli = assertDurableIsolation();
  scratch = mkdtempSync(path.join(tmpdir(), 'agf06-durable-'));
  temporal = await startEphemeralTemporal(cli);
  client = new Client({
    connection: temporal.env.connection,
    namespace: temporal.namespace,
  });
});

after(async () => {
  const errors: unknown[] = [];
  for (const child of [...children]) {
    child.kill('SIGKILL');
  }
  for (const fixture of fixtures) {
    await fixture.stop().catch((e: unknown) => errors.push(e));
  }
  fixtures.clear();
  await temporal?.teardown().catch((e: unknown) => errors.push(e));
  if (scratch !== undefined) {
    rmSync(scratch, { recursive: true, force: true });
  }
  assert.equal(
    scratch !== undefined && existsSync(scratch),
    false,
    'scratch directory removed',
  );
  assert.deepEqual(errors, [], 'teardown errors');
});

// ---- D1 bundle -----------------------------------------------------------------------------------------------
describe('D1 bundle', () => {
  it('bundles agent-turn.workflow.ts without any plugin', async () => {
    const bundle = await bundleOf(WORKFLOW_FILE);
    assert.ok(bundle.code.length > 0);
    assert.match(bundle.code, /agentTurnWorkflow/);
  });
  it('fails for node-import.workflow.ts on the node:fs scheme', async () => {
    // The webpack error detail (the unhandled scheme) is reported through the bundler logger, not the thrown message.
    const logged: string[] = [];
    const record = (_level: string, message: string): void =>
      void logged.push(message);
    const logger = {
      log: record,
      trace: (m: string) => record('trace', m),
      debug: (m: string) => record('debug', m),
      info: (m: string) => record('info', m),
      warn: (m: string) => record('warn', m),
      error: (m: string) => record('error', m),
    };
    await assert.rejects(
      () => bundleWorkflowCode({ workflowsPath: NODE_IMPORT_FILE, logger }),
      /Webpack finished with errors/,
    );
    const text = logged.join('\n');
    assert.match(text, /UnhandledSchemeError/, text);
    assert.match(text, /Reading from "node:fs" is not handled/, text);
  });
});

// ---- D2 equivalence ------------------------------------------------------------------------------------------
// The AGF-04 fixed scenario (packages/ai/agents/test/fixtures/scripted-ports.mjs RESEARCH_SCENARIO), re-declared by copy of
// its shape: two serial reads in one proposal batch, then a text answer. Tool outputs are the research agent's real
// read_record_v1 projections (the Workflow executes the real tools; the in-process run scripts the same outcomes).
const call = (toolCallId: string, toolName: string, input: { id: string }) => ({
  toolCallId,
  toolName,
  input,
});
const SCENARIO = Object.freeze({
  name: 'research-two-reads-then-answer',
  answer: 'A says alpha; B says beta.',
  calls: [
    call('c1', 'read_record_v1', { id: 'rec-a' }),
    call('c2', 'read_record_v1', { id: 'rec-b' }),
  ],
  outputs: [
    { id: 'rec-a', title: 'Alpha findings', excerpt: 'Observed: alpha holds.' },
    {
      id: 'rec-b',
      title: 'Beta findings',
      excerpt: 'Observed: beta is inconclusive.',
    },
  ],
  expectedOutcome: {
    status: 'completed',
    code: 'ok',
    answer: 'A says alpha; B says beta.',
    steps: 2,
    toolAttempts: 2,
    notInvoked: [],
    effects: { knownEffectIds: [], unresolvedEffectRefs: [] },
    cleanup: 'settled',
  },
});
const MARKER = { openrouter: { reasoning_details: [] } };

/** Wire frame for a tool-call completion that also carries `reasoning_details` (the R01 negative). */
const callsWithReasoning = (
  details: unknown[],
  ...batch: [string, string, string][]
): Frame => {
  const base = callsFrame(...batch);
  const body = base.body as { choices: { message: Record<string, unknown> }[] };
  body.choices[0]!.message['reasoning_details'] = details;
  return base;
};

describe('D2 equivalence', () => {
  it('the AGF-04 scripted scenario yields the same outcome and message group in-process and as a Workflow', async () => {
    const fixture = await newFixture();
    const taskQueue = uid('d2');
    const worker = await forkWorker({
      identity: 'A',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle: await bundlePath(),
    });
    fixture.script(
      callsFrame(
        ['c1', 'read_record_v1', '{"id":"rec-a"}'],
        ['c2', 'read_record_v1', '{"id":"rec-b"}'],
      ),
      textFrame(SCENARIO.answer),
    );
    const ids = newIds();
    const input = await turnInput(RESEARCH_SPEC, ids);
    const { started, result } = await runTurnWorkflow(input, taskQueue);

    // Workflow side.
    assert.equal(result.open, 'opened');
    assert.equal(result.closed, 'closed');
    const history = await fetchHistory(started.handle);
    savedHistories.d2 = history;
    const summary = summarizeHistory(history);
    const stepResults = activityResults(
      history,
      'generateAgentStep',
    ) as StepObservation[];
    const stepInputs = activityInputs(history, 'generateAgentStep').map(
      (args) => args[0] as { request: StepRequest },
    );

    // In-process side: the same scenario through the core over scripted ports. The scripted responseMessages are
    // authored from the scenario (assistant tool-call parts; the marker on the first call), not read from the Workflow.
    const proposals: StepObservation = {
      kind: 'proposals',
      calls: SCENARIO.calls,
      responseMessages: [
        {
          role: 'assistant',
          content: SCENARIO.calls.map((c, index) => ({
            type: 'tool-call' as const,
            toolCallId: c.toolCallId,
            toolName: c.toolName,
            input: c.input,
            ...(index === 0 ? { providerOptions: MARKER } : {}),
          })),
        },
      ],
    };
    const answer: StepObservation = {
      kind: 'answer',
      text: SCENARIO.answer,
      responseMessages: [
        {
          role: 'assistant',
          content: [{ type: 'text', text: SCENARIO.answer }],
        },
      ],
    };
    const local = await runInProcess(
      input,
      [proposals, answer],
      SCENARIO.outputs.map((output) => ({ kind: 'ok' as const, output })),
    );

    assert.deepEqual(normalized(local.outcome), {
      ...ids,
      ...SCENARIO.expectedOutcome,
    });
    assert.deepEqual(
      normalized(result.outcome),
      normalized(local.outcome),
      'identical outcome object',
    );
    // The message group: what the model saw at step 2 (assistant tool-call message, then the tool results).
    assert.equal(stepInputs.length, 2);
    assert.deepEqual(
      normalized(stepInputs[1]!.request.messages),
      normalized(local.requests[1]!.messages),
      'identical message group at step 2',
    );
    assert.deepEqual(
      normalized(stepInputs[0]!.request.messages),
      normalized(local.requests[0]!.messages),
      'identical step 1 messages',
    );
    assert.deepEqual(
      normalized(stepResults[0]),
      normalized(proposals),
      'identical step-1 observation',
    );
    assert.deepEqual(
      normalized(stepResults[1]),
      normalized(answer),
      'identical step-2 observation',
    );

    // One POST per logical step; lane port counters; maxRetries 0 evidence.
    assert.equal(fixture.counters.modelPosts, 2);
    assert.equal(fixture.counters.unexpectedModelCalls, 0);
    assert.equal(fixture.scriptRemaining(), 0);
    assert.equal(
      fixture.modelRequests.length,
      stepInputs.length,
      'one POST per logical step',
    );
    assert.equal(
      new Set(stepInputs.map((i) => i.request.logicalAttemptId)).size,
      2,
      'distinct logical attempt per step',
    );
    assert.equal(fixture.counters.opens, 1);
    assert.equal(fixture.counters.binds, 2);
    assert.equal(fixture.counters.reservations, 2);
    assert.equal(fixture.counters.authorizes, 2);
    assert.equal(fixture.counters.settles, 2);
    assert.equal(fixture.counters.closes, 1);
    assert.equal(fixture.counters.settlesAfterClose, 0);
    assert.equal(fixture.counters.executorRefusals, 0);
    const operation = fixture.operation(ids.taskId)!;
    assert.equal(operation.closed, true);
    assert.equal(operation.logical, 2);
    assert.equal(operation.physical, 2);
    assert.equal(operation.inFlight, undefined);
    // History: every operation scheduled and completed exactly once, no retry, no timeout.
    assert.equal(countOf(summary, 'ActivityTaskScheduled'), 6); // open, 2 steps, 2 reads, close
    assert.equal(countOf(summary, 'ActivityTaskStarted'), 6);
    assert.equal(countOf(summary, 'ActivityTaskCompleted'), 6);
    assert.equal(countOf(summary, 'ActivityTaskTimedOut'), 0);
    assert.ok(
      summary.activityStarted.every(
        (s) => s.attempt === 1 && s.identity === 'A',
      ),
    );
    await worker.shutdown();
  });

  it('maxRetries 0: a provider error is POSTed once per physical attempt, never retried by the SDK', async () => {
    const fixture = await newFixture();
    const taskQueue = uid('d2-retry');
    const worker = await forkWorker({
      identity: 'A',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle: await bundlePath(),
    });
    fixture.script(
      errorFrame(500),
      errorFrame(500),
      errorFrame(500),
      errorFrame(500),
    );
    const ids = newIds();
    const { result } = await runTurnWorkflow(
      await turnInput(RESEARCH_SPEC, ids),
      taskQueue,
    );
    assert.equal(result.outcome?.status, 'failed');
    const operation = fixture.operation(ids.taskId)!;
    // The lane may legitimately retry a transient failure as a new physical attempt; the SDK must not add POSTs.
    assert.equal(
      fixture.counters.modelPosts,
      operation.physical,
      JSON.stringify(operation),
    );
    assert.equal(operation.logical, 1);
    assert.equal(fixture.counters.unexpectedModelCalls, 0);
    await worker.shutdown();
  });

  it('R01 marker is byte-identical through the Activity result and the next request after the history round trip', async () => {
    const fixture = await newFixture();
    const taskQueue = uid('d2-marker');
    const worker = await forkWorker({
      identity: 'A',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle: await bundlePath(),
    });
    fixture.script(
      callsFrame(['c1', 'read_record_v1', '{"id":"rec-a"}']),
      textFrame('done'),
    );
    const { started } = await runTurnWorkflow(
      await turnInput(RESEARCH_SPEC),
      taskQueue,
    );
    const history = await fetchHistory(started.handle);
    const [first] = activityResults(history, 'generateAgentStep') as {
      responseMessages: { content: { providerOptions?: unknown }[] }[];
    }[];
    const markerBytes = JSON.stringify(MARKER);
    const inResult = first!.responseMessages[0]!.content[0]!.providerOptions;
    assert.equal(JSON.stringify(inResult), markerBytes);
    const second = activityInputs(history, 'generateAgentStep')[1]![0] as {
      request: { messages: { content: unknown }[] };
    };
    const assistant = second.request.messages.find(
      (m) => (m as { role?: string }).role === 'assistant',
    ) as {
      content: { providerOptions?: unknown }[];
    };
    assert.equal(
      JSON.stringify(assistant.content[0]!.providerOptions),
      markerBytes,
      'marker in the next request',
    );
    assert.equal(
      JSON.stringify(first!.responseMessages[0]),
      JSON.stringify(assistant),
      'whole assistant message is byte-identical',
    );
    await worker.shutdown();
  });

  it('a nonempty reasoning detail is refused through the Activity: no tool effect, sticky stop recorded', async () => {
    const fixture = await newFixture();
    const taskQueue = uid('d2-reasoning');
    const worker = await forkWorker({
      identity: 'A',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle: await bundlePath(),
    });
    fixture.script(
      callsWithReasoning(
        [{ type: 'reasoning.text', text: 'secret' }],
        ['c1', 'read_record_v1', '{"id":"rec-a"}'],
      ),
      textFrame('never'),
    );
    const ids = newIds();
    const { started, result } = await runTurnWorkflow(
      await turnInput(RESEARCH_SPEC, ids),
      taskQueue,
    );
    const history = await fetchHistory(started.handle);
    const [observation] = activityResults(
      history,
      'generateAgentStep',
    ) as StepObservation[];
    assert.deepEqual(observation, {
      kind: 'failed',
      code: 'unsupported-continuation-state',
    });
    assert.equal(result.outcome?.code, 'generation-failed');
    assert.equal(result.outcome?.toolAttempts, 0);
    assert.equal(
      activityInputs(history, 'executeAgentTool').length,
      0,
      'no tool Activity scheduled',
    );
    assert.equal(fixture.counters.modelPosts, 1);
    assert.equal(fixture.scriptRemaining(), 1);
    // The sticky stop is the turn core's: first stop wins, no later generation (script untouched), owner closed.
    assert.equal(result.outcome?.status, 'failed');
    assert.equal(result.outcome?.steps, 1);
    assert.equal(fixture.operation(ids.taskId)!.logical, 1);
    assert.equal(fixture.counters.settles, 1);
    assert.equal(
      fixture.operation(ids.taskId)!.quantity,
      USAGE.total_tokens,
      'settled with known quantity',
    );
    assert.deepEqual(result.outcome?.effects, {
      knownEffectIds: [],
      unresolvedEffectRefs: [],
    });
    assert.equal(fixture.operation(ids.taskId)!.closed, true);
    await worker.shutdown();
  });
});

// ---- port contract M2: serialized atomic bind ---------------------------------------------------------------
describe('M2 concurrent bindStep', () => {
  it('two simultaneous binds for one operation: exactly one bound, the other denied', async () => {
    const fixture = await newFixture();
    const executor = {
      namespace: 'default',
      workflowId: 'wf-m2',
      runId: 'run-m2',
    };
    const ports = createUsagePorts(fixture.url, 'task-m2', executor);
    const opened = await ports.openTask();
    assert.equal(opened.kind, 'opened');
    const operationId = (opened as { operationId: string }).operationId;
    const [first, second] = await Promise.all([
      ports.bindStep(operationId, executor, 'attempt-1'),
      ports.bindStep(operationId, executor, 'attempt-2'),
    ]);
    assert.equal(first.kind, 'bound');
    assert.deepEqual(second, { kind: 'denied', reason: 'in-flight' });
    assert.equal(fixture.counters.binds, 2);
    assert.equal(fixture.counters.bound, 1);
    assert.equal(fixture.counters.bindDenied, 1);
    assert.equal(fixture.operation('task-m2')!.logical, 1);
  });
});

// ---- D3 recovery ---------------------------------------------------------------------------------------------
describe('D3 recovery', () => {
  const NEW_LABEL = 'New label';
  const replaceCall = {
    toolCallId: 'c1',
    toolName: 'replace_label_v1',
    input: { recordId: 'doc-1', expectedRevision: 3, label: NEW_LABEL },
  };

  it('worker A drains while its tool Activity finishes; worker B completes the SAME Run', async () => {
    const fixture = await newFixture();
    const taskQueue = uid('d3');
    const bundle = await bundlePath();
    // The mutating tool's reply is held on B1 (after the commit), well inside the 60 s start-to-close.
    fixture.holdReply('write', 'B1');
    fixture.barriers.B1.arm();
    fixture.script(
      callsFrame(['c1', 'replace_label_v1', JSON.stringify(replaceCall.input)]),
      textFrame('Label replaced.'),
    );
    const workerA = await forkWorker({
      identity: 'A',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle,
      graceMs: 30_000,
    });
    const ids = newIds();
    const input = await turnInput(EDITING_SPEC, ids);
    const started = await startTurn(input, taskQueue);

    await fixture.barriers.B1.reached(30_000);
    assert.equal(
      fixture.commitLog.length,
      1,
      'tool commit observed before the shutdown',
    );
    assert.equal(fixture.counters.modelPosts, 1);
    await workerA.requestShutdown(); // 'draining': polling stopped, the tool Activity is still in flight
    assert.equal(
      workerA.messages.some((m) => m['type'] === 'stopped'),
      false,
      'A has not stopped while the tool is held',
    );
    fixture.barriers.B1.release();
    await workerA.waitFor('stopped', 60_000);
    await workerA.exited(60_000);

    const workerB = await forkWorker({
      identity: 'B',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle,
      graceMs: 30_000,
    });
    const result = await resultOf(started);
    const history = await fetchHistory(started.handle);
    savedHistories.d3 = history;
    const summary = summarizeHistory(history);

    // Counters: step-1 generation one POST, tool commit one, no duplicate effect.
    assert.equal(
      fixture.counters.modelPosts,
      2,
      'step 1 and step 2 one POST each',
    );
    assert.equal(fixture.counters.commits, 1);
    assert.equal(fixture.commitLog.length, 1);
    assert.equal(fixture.counters.toolWrites, 1);
    assert.equal(fixture.counters.readbacks, 0);
    assert.equal(fixture.counters.unexpectedModelCalls, 0);
    assert.equal(fixture.counters.executorRefusals, 0);
    assert.equal(fixture.records.get('doc-1')?.label, NEW_LABEL);

    // History: one scheduled Activity per operation, none retried or timed out.
    assert.deepEqual(
      summary.scheduled.map((s) => s.activity),
      [
        'openAgentTask',
        'generateAgentStep',
        'executeAgentTool',
        'generateAgentStep',
        'closeAgentOperation',
      ],
    );
    assert.equal(
      countOf(summary, 'ActivityTaskScheduled'),
      countOf(summary, 'ActivityTaskCompleted'),
    );
    assert.equal(countOf(summary, 'ActivityTaskTimedOut'), 0);
    assert.ok(summary.activityStarted.every((s) => s.attempt === 1));
    const by = (activity: string) =>
      summary.activityStarted
        .filter((s) => s.activity === activity)
        .map((s) => s.identity);
    assert.deepEqual(
      by('generateAgentStep'),
      ['A', 'B'],
      'step 1 on A, step 2 on B',
    );
    assert.deepEqual(by('openAgentTask'), ['A']);
    assert.deepEqual(
      by('executeAgentTool'),
      ['A'],
      'the held tool Activity completed on A',
    );
    assert.deepEqual(by('closeAgentOperation'), ['B']);
    // Every WorkflowTaskStarted after A's last (the one before shutdown) carries B; A's came first.
    const ids3 = summary.workflowTaskIdentities;
    const firstB = ids3.indexOf('B');
    assert.ok(firstB > 0, JSON.stringify(ids3));
    assert.ok(
      ids3.slice(0, firstB).every((i) => i === 'A'),
      JSON.stringify(ids3),
    );
    assert.ok(
      ids3.slice(firstB).every((i) => i === 'B'),
      JSON.stringify(ids3),
    );
    assert.ok(new Set(ids3).size === 2);
    const described = await started.handle.describe();
    assert.equal(
      (await started.handle.query<{ runId: string }>('identity')).runId,
      described.runId,
      'same Run ID',
    );
    assert.equal(
      fixture.operation(ids.taskId)!.executor.runId,
      described.runId,
      'owner is the one Run',
    );

    // Outcome equals the in-process reference for the same script.
    const toolOutput = activityResults(history, 'executeAgentTool')[0] as {
      kind: string;
      output: unknown;
    };
    assert.equal(toolOutput.kind, 'ok');
    const proposals: StepObservation = {
      kind: 'proposals',
      calls: [replaceCall],
      responseMessages: [
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'c1',
              toolName: 'replace_label_v1',
              input: replaceCall.input,
            },
          ],
        },
      ],
    };
    const answer: StepObservation = {
      kind: 'answer',
      text: 'Label replaced.',
      responseMessages: [
        {
          role: 'assistant',
          content: [{ type: 'text', text: 'Label replaced.' }],
        },
      ],
    };
    const local = await runInProcess(
      input,
      [proposals, answer],
      [{ kind: 'ok', output: toolOutput.output as never }],
    );
    assert.deepEqual(normalized(result.outcome), normalized(local.outcome));
    assert.equal(result.outcome?.code, 'ok');
    assert.equal(result.closed, 'closed');
    await workerB.shutdown();
  });
});

// ---- M2: settle after close, M4: import hygiene --------------------------------------------------------------
describe('M2 settle after close', () => {
  it('closeTask is accepted while an attempt is in flight and the late settle is accepted and counted', async () => {
    const fixture = await newFixture();
    const executor = {
      namespace: 'default',
      workflowId: 'wf-m2b',
      runId: 'run-m2b',
    };
    const ports = createUsagePorts(fixture.url, 'task-m2b', executor);
    const opened = (await ports.openTask()) as { operationId: string };
    const bound = await ports.bindStep(
      opened.operationId,
      executor,
      'attempt-1',
    );
    assert.equal(bound.kind, 'bound');
    assert.equal(await ports.closeTask('test'), 'closed');
    const attempt = {
      taskId: opened.operationId,
      logicalAttemptId: 'attempt-1',
      logicalOrdinal: 1,
      physicalOrdinal: 1,
      lease: (bound as { lease: string }).lease,
    };
    const settled = await ports.settleAttempt(
      attempt as never,
      {
        sent: false,
        quantity: { state: 'absent' },
        cost: { state: 'absent' },
        cleanup: 'confirmed',
      } as never,
    );
    assert.notEqual((settled as { kind: string }).kind, 'ack-unknown');
    assert.equal(fixture.counters.settlesAfterClose, 1);
    assert.equal(fixture.counters.settleRefused, 0);
  });
});

describe('M4 import hygiene', () => {
  it('imports neither the AGF-05 fixtures nor the agents root', () => {
    const source = readFileSync(new URL(import.meta.url), 'utf8');
    const specifiers = [
      ...source.matchAll(
        /^\s*(?:import|export)\b[^;]*?from\s+['"]([^'"]+)['"]/gm,
      ),
    ].map((m) => m[1] as string);
    assert.ok(specifiers.length > 0);
    assert.ok(
      !specifiers.some((x) => x.includes('agent-turn/fixtures')),
      'no AGF-05 fixtures import',
    );
    assert.ok(
      !specifiers.some((x) => x === '@offscreen/agents'),
      'no agents root import',
    );
  });
});

const waitUntil = async (
  probe: () => boolean,
  what: string,
  timeoutMs = 30_000,
): Promise<void> => {
  const end = Date.now() + timeoutMs;
  while (!probe()) {
    if (Date.now() > end) {
      throw new Error(`WAIT_TIMEOUT_${what}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
};
const WRITE_INPUT = {
  recordId: 'doc-1',
  expectedRevision: 3,
  label: 'New label',
};
const writeScript = (fixture: FixtureServer, answer?: string): void =>
  fixture.script(
    callsFrame(['c1', 'replace_label_v1', JSON.stringify(WRITE_INPUT)]),
    ...(answer === undefined ? [] : [textFrame(answer)]),
  );
const HEARTBEAT_TYPES: unknown[] = [4, 'TIMEOUT_TYPE_HEARTBEAT'];

// ---- D5 uncertain mutation -----------------------------------------------------------------------------------
describe('D5 uncertain mutation', () => {
  it('SIGKILL after the commit: heartbeat timeout, no second write start, readback applied, one commit', async () => {
    const fixture = await newFixture();
    const taskQueue = uid('d5');
    const bundle = await bundlePath();
    fixture.barriers.B2.arm(); // the write reply is held on B2 (default), after the commit
    writeScript(fixture, 'Label replaced.');
    const workerA = await forkWorker({
      identity: 'A',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle,
    });
    const ids = newIds();
    const input = await turnInput(EDITING_SPEC, ids, {
      heartbeatTimeoutMs: 2_000,
    });
    const started = await startTurn(input, taskQueue);
    await fixture.barriers.B2.reached(30_000);
    assert.equal(fixture.commitLog.length, 1);
    await workerA.kill();
    fixture.barriers.B2.release();
    const workerB = await forkWorker({
      identity: 'B',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle,
    });
    const result = await resultOf(started);
    const history = await fetchHistory(started.handle);
    savedHistories.d5 = history;
    const summary = summarizeHistory(history);

    assert.equal(summary.timedOut.length, 1);
    assert.equal(summary.timedOut[0]!.activity, 'executeAgentTool');
    assert.ok(
      HEARTBEAT_TYPES.includes(summary.timedOut[0]!.timeoutType),
      String(summary.timedOut[0]!.timeoutType),
    );
    assert.equal(summary.timedOut[0]!.attempt, 1);
    assert.equal(
      summary.activityStarted.filter((s) => s.activity === 'executeAgentTool')
        .length,
      1,
      'no second write start',
    );
    assert.deepEqual(
      summary.scheduled.map((x) => x.activity),
      [
        'openAgentTask',
        'generateAgentStep',
        'executeAgentTool',
        'readbackAgentTool',
        'generateAgentStep',
        'closeAgentOperation',
      ],
    );
    assert.deepEqual(
      summary.activityStarted
        .filter(
          (s) =>
            s.activity === 'readbackAgentTool' ||
            s.activity === 'closeAgentOperation',
        )
        .map((s) => s.identity),
      ['B', 'B'],
    );
    const readback = activityResults(history, 'readbackAgentTool')[0] as {
      state: string;
      revision: number;
    };
    assert.equal(readback.state, 'applied');
    assert.equal(fixture.counters.commits, 1);
    assert.equal(fixture.counters.toolWrites, 1);
    assert.equal(fixture.counters.readbacks, 1);
    assert.equal(fixture.counters.modelPosts, 2);
    assert.equal(result.outcome?.code, 'ok');
    assert.equal(result.closed, 'closed');
    await workerB.shutdown();
  });

  it('variant: an indeterminate readback holds the turn as unknown-effect with no retry or later generation', async () => {
    const fixture = await newFixture();
    const taskQueue = uid('d5v');
    const bundle = await bundlePath();
    fixture.barriers.B2.arm();
    fixture.setReadbackMode('indeterminate');
    writeScript(fixture, 'never');
    const workerA = await forkWorker({
      identity: 'A',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle,
    });
    const ids = newIds();
    const started = await startTurn(
      await turnInput(EDITING_SPEC, ids, { heartbeatTimeoutMs: 2_000 }),
      taskQueue,
    );
    await fixture.barriers.B2.reached(30_000);
    await workerA.kill();
    fixture.barriers.B2.release();
    const workerB = await forkWorker({
      identity: 'B',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle,
    });
    const result = await resultOf(started);
    const summary = summarizeHistory(await fetchHistory(started.handle));
    assert.equal(result.outcome?.code, 'unknown-effect');
    assert.equal(result.outcome?.status, 'failed');
    assert.equal(result.outcome?.effects.unresolvedEffectRefs.length, 1);
    assert.equal(fixture.counters.commits, 1);
    assert.equal(fixture.counters.toolWrites, 1, 'the write is never retried');
    assert.equal(
      summary.activityStarted.filter((s) => s.activity === 'executeAgentTool')
        .length,
      1,
    );
    assert.equal(
      summary.activityStarted.filter((s) => s.activity === 'generateAgentStep')
        .length,
      1,
      'no later generation',
    );
    assert.equal(fixture.counters.modelPosts, 1);
    assert.equal(fixture.scriptRemaining(), 1);
    await workerB.shutdown();
  });
});

describe('D5 failed readback', () => {
  it('a readback Activity that throws is an unknown-effect hold: no write retry, the operation still closes once', async () => {
    const fixture = await newFixture();
    const taskQueue = uid('d5r');
    const bundle = await bundlePath();
    fixture.barriers.B2.arm();
    writeScript(fixture, 'never');
    const workerA = await forkWorker({
      identity: 'A',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle,
    });
    const ids = newIds();
    const started = await startTurn(
      await turnInput(EDITING_SPEC, ids, { heartbeatTimeoutMs: 2_000 }),
      taskQueue,
    );
    await fixture.barriers.B2.reached(30_000);
    await workerA.kill();
    fixture.barriers.B2.release();
    const workerB = await forkWorker({
      identity: 'B',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle,
      failReadback: true,
    });
    const result = await resultOf(started);
    const summary = summarizeHistory(await fetchHistory(started.handle));
    assert.equal(
      countOf(summary, 'ActivityTaskFailed'),
      1,
      'the readback Activity failed',
    );
    assert.equal(result.outcome?.code, 'unknown-effect');
    assert.equal(result.outcome?.effects.unresolvedEffectRefs.length, 1);
    assert.equal(fixture.counters.toolWrites, 1, 'no write retry');
    assert.equal(fixture.counters.commits, 1);
    assert.equal(fixture.counters.modelPosts, 1);
    assert.equal(result.closed, 'closed');
    assert.equal(
      fixture.operation(ids.taskId)!.closeReasons.length,
      1,
      'closed once',
    );
    await workerB.shutdown();
  });
});

// ---- D6 cancellation -----------------------------------------------------------------------------------------
describe('D6 cancellation', () => {
  it('cancel during the tool Activity: non-cancellable readback and close, no later generation, effect retained', async () => {
    const fixture = await newFixture();
    const taskQueue = uid('d6');
    const worker = await forkWorker({
      identity: 'A',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle: await bundlePath(),
    });
    fixture.barriers.B2.arm();
    writeScript(fixture, 'never');
    const ids = newIds();
    const started = await startTurn(
      await turnInput(EDITING_SPEC, ids),
      taskQueue,
    );
    await fixture.barriers.B2.reached(30_000);
    assert.equal(fixture.commitLog.length, 1);
    await cancelTurn(started);
    const result = await resultOf(started);
    fixture.barriers.B2.release();
    const history = await fetchHistory(started.handle);
    const summary = summarizeHistory(history);
    assert.ok(
      countOf(summary, 'WorkflowExecutionCancelRequested') === 1,
      'cancellation requested',
    );
    assert.deepEqual(
      summary.scheduled.map((x) => x.activity),
      [
        'openAgentTask',
        'generateAgentStep',
        'executeAgentTool',
        'readbackAgentTool',
        'closeAgentOperation',
      ],
    );
    assert.equal(
      (activityResults(history, 'readbackAgentTool')[0] as { state: string })
        .state,
      'applied',
    );
    assert.equal(result.outcome?.code, 'cancelled');
    assert.equal(result.outcome?.status, 'cancelled');
    assert.equal(
      result.outcome?.effects.knownEffectIds.length,
      1,
      'known applied effect retained',
    );
    assert.equal(result.outcome?.effects.unresolvedEffectRefs.length, 0);
    assert.equal(fixture.counters.modelPosts, 1);
    assert.equal(fixture.counters.commits, 1);
    assert.equal(fixture.counters.closes, 1);
    await worker.shutdown();
  });
});

// ---- D7 owner fence ------------------------------------------------------------------------------------------
describe('D7 owner fence', () => {
  it('(a) a second start with the same Workflow ID conflicts; the open count stays 1', async () => {
    const fixture = await newFixture();
    const taskQueue = uid('d7a');
    const worker = await forkWorker({
      identity: 'A',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle: await bundlePath(),
    });
    fixture.barriers.B2.arm();
    writeScript(fixture, 'Label replaced.');
    const input = await turnInput(EDITING_SPEC);
    const first = await startTurn(input, taskQueue);
    await fixture.barriers.B2.reached(30_000);
    await assert.rejects(
      startTurn(input, taskQueue, first.workflowId),
      (e: Error) => /already started/i.test(`${e.name} ${e.message}`),
    );
    assert.equal(fixture.counters.opens, 1);
    assert.equal(fixture.counters.existingOpens, 0);
    fixture.barriers.B2.release();
    assert.equal((await resultOf(first)).outcome?.code, 'ok');
    assert.equal(fixture.counters.opens, 1);
    await worker.shutdown();
  });

  it('(b) a foreign Workflow presenting the operationRef is refused with zero reservations', async () => {
    const fixture = await newFixture();
    const taskQueue = uid('d7b');
    const worker = await forkWorker({
      identity: 'A',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle: await bundlePath(),
    });
    fixture.script(textFrame('first answer'));
    const input = await turnInput(EDITING_SPEC);
    assert.equal(
      (await runTurnWorkflow(input, taskQueue)).result.outcome?.code,
      'ok',
    );
    const before = { ...fixture.counters };
    const foreign = await runTurnWorkflow(input, taskQueue); // new Workflow ID, same task and operationRef
    assert.equal(foreign.result.open, 'existing');
    assert.notEqual(foreign.result.outcome?.code, 'ok');
    assert.equal(foreign.result.closed, undefined, 'a non-owner never closes');
    assert.equal(
      fixture.counters.reservations,
      before.reservations,
      'zero new reservations',
    );
    assert.equal(fixture.counters.modelPosts, before.modelPosts);
    assert.equal(fixture.counters.authorizes, before.authorizes);
    assert.ok(fixture.counters.bindDenied > before.bindDenied);
    assert.equal(fixture.counters.closes, 1);
    await worker.shutdown();
  });

  it('(c) a new Run of the same Workflow ID with the original operationRef sees `existing` and is refused', async () => {
    const fixture = await newFixture();
    const taskQueue = uid('d7c');
    const worker = await forkWorker({
      identity: 'A',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle: await bundlePath(),
    });
    fixture.barriers.B2.arm();
    writeScript(fixture);
    const ids = newIds();
    const input = await turnInput(EDITING_SPEC, ids);
    const first = await startTurn(input, taskQueue);
    await fixture.barriers.B2.reached(30_000);
    const owner = fixture.operation(ids.taskId)!.executor;
    await terminateTurn(first);
    fixture.barriers.B2.release();
    const before = { ...fixture.counters };
    const second = await temporalClient().workflow.start('agentTurnWorkflow', {
      taskQueue,
      workflowId: first.workflowId,
      args: [input],
      workflowIdReusePolicy:
        WorkflowIdReusePolicy.WORKFLOW_ID_REUSE_POLICY_ALLOW_DUPLICATE, // test only
      workflowExecutionTimeout: '2 minutes',
    });
    const result = (await second.result()) as AgentTurnResult;
    const described = await second.describe();
    assert.notEqual(described.runId, owner.runId, 'a different Temporal Run');
    assert.equal(result.open, 'existing');
    assert.equal(fixture.counters.existingOpens, before.existingOpens + 1);
    assert.notEqual(result.outcome?.code, 'ok');
    assert.equal(result.closed, undefined);
    assert.ok(
      fixture.counters.bindDenied > before.bindDenied,
      'step refused by the exact-Run fence',
    );
    assert.equal(fixture.counters.modelPosts, 1, 'no second send');
    assert.equal(fixture.counters.reservations, before.reservations);
    // The tool Activity has no verify endpoint: its fencing is evidenced by the commit log only. The replacement
    // Run never reaches a tool (its step is refused), and the single commit carries the first Run's identity.
    assert.equal(fixture.commitLog.length, 1);
    assert.equal(fixture.counters.toolWrites, 1);
    assert.equal(
      (fixture.commitLog[0]!.executor as { runId?: string }).runId,
      owner.runId,
    );
    await worker.shutdown();
  });

  it('(d) executorFromActivityInfo refuses a missing workflowExecution or an empty namespace', () => {
    const ok = {
      namespace: 'default',
      workflowExecution: { workflowId: 'w', runId: 'r' },
    };
    assert.deepEqual(executorFromActivityInfo(ok), {
      namespace: 'default',
      workflowId: 'w',
      runId: 'r',
    });
    assert.throws(
      () => executorFromActivityInfo({ namespace: 'default' }),
      /EXECUTOR_IDENTITY_REFUSED/,
    );
    assert.throws(
      () => executorFromActivityInfo({ ...ok, namespace: '' }),
      /EXECUTOR_IDENTITY_REFUSED/,
    );
    assert.throws(
      () =>
        executorFromActivityInfo({
          namespace: 'default',
          workflowExecution: { workflowId: 'w' },
        }),
      /EXECUTOR_IDENTITY_REFUSED/,
    );
    assert.throws(
      () =>
        executorFromActivityInfo({
          namespace: 'default',
          workflowExecution: { runId: 'r' },
        }),
      /EXECUTOR_IDENTITY_REFUSED/,
    );
  });

  it('(e2) a mismatched identity planted for the tool Activity is refused: denied, no effect, no commit', async () => {
    const fixture = await newFixture();
    const taskQueue = uid('d7e2');
    const worker = await forkWorker({
      identity: 'A',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle: await bundlePath(),
    });
    fixture.barriers.B2.arm(); // never reached: the write must not run
    writeScript(fixture, 'never');
    const input = await turnInput(EDITING_SPEC, newIds(), {
      plantedExecutor: {
        namespace: 'default',
        workflowId: 'planted-wf',
        runId: 'planted-run',
      },
      plantedOn: 'tool',
    });
    const { started, result } = await runTurnWorkflow(input, taskQueue);
    const [outcome] = activityResults(
      await fetchHistory(started.handle),
      'executeAgentTool',
    );
    assert.deepEqual(outcome, {
      kind: 'denied',
      code: 'executor-mismatch',
      effect: 'none',
    });
    assert.equal(result.outcome?.code, 'effect-denied');
    assert.equal(fixture.counters.toolWrites, 0);
    assert.equal(fixture.counters.commits, 0);
    assert.equal(fixture.commitLog.length, 0);
    assert.equal(
      fixture.counters.modelPosts,
      1,
      'the step itself was unaffected',
    );
    fixture.barriers.B2.release();
    await worker.shutdown();
  });

  it('(e) a mismatched identity planted in the input is ignored and refused', async () => {
    const fixture = await newFixture();
    const taskQueue = uid('d7e');
    const worker = await forkWorker({
      identity: 'A',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle: await bundlePath(),
    });
    fixture.script(textFrame('never'));
    const input = await turnInput(EDITING_SPEC, newIds(), {
      plantedExecutor: {
        namespace: 'default',
        workflowId: 'planted-wf',
        runId: 'planted-run',
      },
    });
    const { started, result } = await runTurnWorkflow(input, taskQueue);
    const [observation] = activityResults(
      await fetchHistory(started.handle),
      'generateAgentStep',
    ) as StepObservation[];
    assert.deepEqual(observation, {
      kind: 'refused',
      code: 'executor-mismatch',
    });
    assert.notEqual(result.outcome?.code, 'ok');
    assert.equal(fixture.counters.modelPosts, 0);
    assert.equal(fixture.counters.reservations, 0);
    assert.equal(fixture.counters.binds, 0, 'refused before any lane call');
    await worker.shutdown();
  });
});

// ---- D8 census -----------------------------------------------------------------------------------------------
describe('D8 census', () => {
  const FORBIDDEN =
    /fixture-only-not-a-real-key|apiKey|authorization|bearer|lease-|permit|invokeNative|selectTools|=>\s*\{|function\s*\(|privateActor|actorId/i;
  const BUDGET_BYTES = 170 * 1024; // record section 2.4 history budget (about 170 KiB per turn)

  /**
   * Temporal payloads are bytes. This returns a deep copy of the history in which EVERY byte array (payload `data` and
   * `metadata` in activity inputs/results, workflow input/result, headers, memo, failure details) is replaced by its
   * UTF-8 text, so a text scan sees the real content.
   */
  const decodedView = (value: unknown): unknown => {
    if (ArrayBuffer.isView(value)) {
      return Buffer.from(
        value.buffer,
        value.byteOffset,
        value.byteLength,
      ).toString('utf8');
    }
    if (Array.isArray(value)) {
      return value.map(decodedView);
    }
    if (typeof value === 'object' && value !== null) {
      if ('low' in value && 'high' in value) {
        return value;
      } // Long ids stay as they are
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, decodedView(v)]),
      );
    }
    return value;
  };
  const scan = (
    history: History,
  ): { readonly hit: string | undefined; readonly text: string } => {
    const text = JSON.stringify(decodedView(history));
    return { hit: FORBIDDEN.exec(text)?.[0], text };
  };
  /** A copy of the history whose first scheduled Activity input payload carries `content`. */
  const planted = (history: History, content: string): History => {
    const copy = structuredClone(history);
    const event = (copy.events ?? []).find(
      (e) => eventName(e) === 'ActivityTaskScheduled',
    )!;
    const payload = (
      attributesOf(event)['input'] as { payloads: { data: Uint8Array }[] }
    ).payloads[0]!;
    payload.data = Buffer.from(content, 'utf8');
    return copy;
  };

  it('the old raw JSON scan cannot see payload text, the decoded scan can', () => {
    const history = savedHistories.d2!;
    assert.ok(history, 'D2 history captured');
    const raw = JSON.stringify(history);
    assert.equal(
      raw.includes('Alpha findings'),
      false,
      'payload text is invisible to the raw scan',
    );
    assert.equal(raw.includes('read_record_v1'), false);
    const { text } = scan(history);
    assert.ok(
      text.includes('Alpha findings'),
      'decoded scan sees tool output text',
    );
    assert.ok(text.includes('read_record_v1'));
  });

  it('positive controls: a planted sentinel, credential or lease in a payload is detected; clean histories are clean', () => {
    const clean = savedHistories.d2!;
    assert.equal(scan(clean).hit, undefined);
    for (const content of [
      '{"note":"fixture-only-not-a-real-key"}',
      '{"authorization":"Bearer abc"}',
      '{"lease":"lease-op-1"}',
      '{"closure":"x = () => { return 1 }"}',
      '{"privateActor":{"actorId":"a1"}}',
    ]) {
      const dirty = planted(clean, content);
      assert.equal(
        FORBIDDEN.test(JSON.stringify(dirty)),
        false,
        'raw scan is blind to the planted payload',
      );
      assert.ok(scan(dirty).hit, `decoded scan detects ${content}`);
    }
  });

  it('the exported D2, D3 and D5 histories hold no credential, permit, closure source or private actor field', () => {
    for (const [name, history] of Object.entries(savedHistories)) {
      assert.ok(history, `${name} history captured`);
      const { hit, text } = scan(history);
      assert.equal(hit, undefined, `${name}: ${hit}`);
      assert.ok(
        text.includes('openAgentTask'),
        'the scan covers decoded history',
      );
      const bytes = Buffer.byteLength(JSON.stringify(history), 'utf8');
      assert.ok(bytes <= BUDGET_BYTES, `${name}: ${bytes} bytes`);
      console.log(
        `D8 ${name}: ${bytes} bytes, ${history.events?.length} events`,
      );
    }
  });

  it('historySize is checked against the admitted limit: the step is refused with history-limit before any send', async () => {
    const fixture = await newFixture();
    const taskQueue = uid('d8');
    const worker = await forkWorker({
      identity: 'A',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle: await bundlePath(),
    });
    fixture.script(textFrame('never'));
    const ids = newIds();
    const { started, result } = await runTurnWorkflow(
      await turnInput(RESEARCH_SPEC, ids, { historyBudgetBytes: 1 }),
      taskQueue,
    );
    const history = await fetchHistory(started.handle);
    const summary = summarizeHistory(history);
    assert.equal(
      countOf(summary, 'WorkflowExecutionContinuedAsNew'),
      0,
      'never continues as new',
    );
    assert.equal(countOf(summary, 'WorkflowExecutionCompleted'), 1);
    assert.equal(
      summary.scheduled.some((x) => x.activity === 'generateAgentStep'),
      false,
      'no generation Activity',
    );
    assert.equal(fixture.counters.modelPosts, 0);
    assert.equal(fixture.counters.reservations, 0);
    // The host refuses the step with the core's `context-limit` observation code, which the turn core reports as a limit stop.
    assert.equal(result.outcome?.code, 'context-limit');
    assert.equal(result.outcome?.steps, 1);
    assert.equal(result.outcome?.toolAttempts, 0);
    assert.ok(
      result.historySize > 1,
      'the observed historySize exceeded the admitted limit',
    );
    assert.equal(result.closed, 'closed');
    assert.equal(fixture.counters.closes, 1);
    assert.equal(
      fixture.operation(ids.taskId)!.closeReasons.length,
      1,
      'closed once',
    );
    await worker.shutdown();
  });

  it('a normal turn stays within the budget and closes once', async () => {
    const fixture = await newFixture();
    const taskQueue = uid('d8n');
    const worker = await forkWorker({
      identity: 'A',
      taskQueue,
      fixtureUrl: fixture.url,
      bundle: await bundlePath(),
    });
    fixture.script(textFrame('fine'));
    const ids = newIds();
    const { result } = await runTurnWorkflow(
      await turnInput(RESEARCH_SPEC, ids),
      taskQueue,
    );
    assert.equal(result.outcome?.code, 'ok');
    assert.ok(result.historySize < 1_048_576);
    assert.equal(fixture.operation(ids.taskId)!.closeReasons.length, 1);
    await worker.shutdown();
  });
});

// ---- D4 replay -----------------------------------------------------------------------------------------------
describe('D4 replay', () => {
  it('the D2 history replays cleanly against the real bundle', async () => {
    assert.ok(savedHistories.d2, 'D2 history captured');
    await replayHistory(savedHistories.d2);
  });
  it('the D3 history replays cleanly', async () => {
    assert.ok(savedHistories.d3, 'D3 history captured');
    await replayHistory(savedHistories.d3);
  });
  it('the D5 history replays cleanly', async () => {
    assert.ok(savedHistories.d5, 'D5 history captured');
    await replayHistory(savedHistories.d5);
  });
  it('reordered.workflow.ts fails the D3 history with a determinism violation', async () => {
    assert.ok(savedHistories.d3, 'D3 history captured');
    await assert.rejects(
      replayHistory(savedHistories.d3, REORDERED_FILE),
      (error: unknown) => {
        const text = `${(error as Error).name}: ${(error as Error).message}`;
        assert.match(text, /determinis|nondeterminis/i, text);
        return true;
      },
    );
  });
});
