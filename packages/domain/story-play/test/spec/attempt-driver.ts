// Drives one Story Play attempt, and one recovery pass, for the specification harness: the
// scripted Storyteller over Models' scripted transport, the injected faults, and the story
// helpers built on them (VERIFICATION.md, Harness: storyteller, runAttempt, recover, startedStory).
//
// The product carries no test hooks. This file creates the product's passage writer over a scripted
// model (its invoker, route, quote and prices) and calls it; faults are the invoker wrapper (before
// and after a send, cancellation) and database triggers (a failed input record, a failed
// publication, a tool call whose result cannot be recorded, which the turn reads as unknown).
// An injected fault is a `FaultInjected` thrown from a port; the product lets it propagate (a
// crashed execution) and the harness reports the attempt as `interrupted`.
import { randomUUID } from 'node:crypto';
import type { Db } from '@offscreen/db';
import type { StepInvocationService } from '@offscreen/models/execution';
import {
  createUsageServices,
  type UsageServices,
} from '@offscreen/usage/composition';
import type { RecoveryRun } from '../../src/attempt/index.js';
import type { PreviewSink } from '../../src/inspection/index.js';
import {
  createAttemptEndServices,
  createStoryPlayWorkerServices,
} from '../../src/story-play.module.js';
import { BeginAttemptService } from '../../src/writing-a-passage/begin-attempt.service.js';
import type {
  AttemptEnd as ProductEnd,
  WritePassageService,
} from '../../src/writing-a-passage/write-passage.service.js';
import {
  toReservationRoute,
  type WriterModel,
  type WriterModels,
} from '../../src/writing-a-passage/writer-model.rules.js';
import type { StoryPlayConfig } from '../../src/story-play-config.types.js';
import type { WriterRoute } from '../../src/schemas/writer-routes.js';
import {
  newStoryteller,
  register,
  scriptedInvoker,
  type StorytellerState,
} from './scripted-model.js';
import type {
  AttemptEnd,
  Fault,
  Participant,
  RecoverOptions,
  ScriptedStep,
  ScriptedStoryteller,
} from './harness.js';
import { losingTheSeal } from './lost-seal.js';
import { isRefusal, type Mode, type StoryPlay } from './target.js';

/** Faults that are failed database writes: the run that meets one has crashed. */
const DATABASE_FAULTS: ReadonlySet<string> = new Set([
  'record_input_fails',
  'before_publish_commit',
  'after_seal',
]);

export class FaultInjected extends Error {
  constructor(readonly fault: Fault) {
    super(`injected fault: ${fault.at}`);
    this.name = 'FaultInjected';
  }
}

export type RecoveryPorts = RecoveryRun;

interface RecoveryEntry {
  recoverAttempts(ports: RecoveryPorts): Promise<void>;
}

const NOT_BUILT = 'not built: the attempt recovery does not exist yet';
const RECOVERY = '../../src/attempt/index.js';

async function loadRecovery(): Promise<RecoveryEntry> {
  // A variable specifier: recovery is T04's and may not exist while this file is typechecked.
  const specifier: string = RECOVERY;
  const entry: unknown = await import(specifier);
  if (!isRecoveryEntry(entry)) {
    throw new Error(NOT_BUILT);
  }
  return entry;
}

function isRecoveryEntry(entry: unknown): entry is RecoveryEntry {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    typeof Reflect.get(entry, 'recoverAttempts') === 'function'
  );
}

/** Maps the product's end of an attempt to the harness's. */
async function endOf(
  env: DriverEnvironment,
  attemptId: string,
  end: ProductEnd,
): Promise<AttemptEnd> {
  if (end.state === 'published') {
    return end;
  }
  const [row] = await env.sql(
    'select state, failure_reason from story_attempt where id = $1',
    [attemptId],
  );
  if (row?.state === 'fenced') {
    return { state: 'fenced' };
  }
  if (row?.state === 'failed') {
    return { state: 'failed', reason: String(row.failure_reason) };
  }
  return { state: 'interrupted' };
}

export interface DriverEnvironment {
  readonly db: Db;
  readonly config: StoryPlayConfig;
  /** The routes the Worker's model calls reserve under; they differ from the config's only in a drift case (SP-203). */
  readonly workerRoutes: {
    readonly live: WriterRoute;
    readonly scripted: WriterRoute;
  };
  readonly play: StoryPlay;
  readonly started: readonly string[];
  readonly clock: { now(): Date; advance(ms: number): void };
  readonly maximumCap: (mode: Mode) => string;
  readonly maximumFor: (
    actor: { userId: string },
    storyId: string,
  ) => Promise<string>;
  readonly startAttempt: (attemptId: string) => Promise<void>;
  readonly preview: PreviewSink;
  readonly sql: (
    text: string,
    params?: readonly unknown[],
  ) => Promise<readonly Record<string, unknown>[]>;
}

/** Installs, once, the triggers that make an insert fail while a fault row asks for it. */
async function installFaultTriggers(env: DriverEnvironment): Promise<void> {
  await env.sql(
    `create table if not exists harness_fault (kind text primary key, call integer)`,
  );
  await env.sql(
    `create or replace function harness_fault_fires() returns trigger language plpgsql as
       $$ begin
            if tg_table_name = 'model_call' then
              if exists (select 1 from harness_fault where kind = 'record_input_fails' and call = new.ordinal) then
                raise exception 'injected failure: recording the input';
              end if;
            elsif tg_table_name = 'story_tool_call' then
              if exists (select 1 from harness_fault where kind = 'tool_unknown'
                  and call = (select count(*) from model_call c join story_attempt a on a.operation_id = c.operation_id where a.id = new.attempt_id)) then
                raise exception 'injected failure: recording the tool result';
              end if;
            elsif exists (select 1 from harness_fault where kind in ('before_publish_commit', 'after_seal')) then
              raise exception 'injected failure: publishing';
            end if;
            return new;
          end $$`,
  );
  await env.sql(`drop trigger if exists harness_record_input on model_call`);
  await env.sql(
    `create trigger harness_record_input before insert on model_call
       for each row execute function harness_fault_fires()`,
  );
  await env.sql(
    `drop trigger if exists harness_tool_result on story_tool_call`,
  );
  await env.sql(
    `create trigger harness_tool_result before insert on story_tool_call
       for each row execute function harness_fault_fires()`,
  );
  await env.sql(`drop trigger if exists harness_publish on story_passage`);
  await env.sql(
    `create constraint trigger harness_publish after insert on story_passage
       deferrable initially deferred for each row execute function harness_fault_fires()`,
  );
}

export function createDriver(env: DriverEnvironment) {
  let latest: StorytellerState | undefined;
  const states = new WeakMap<ScriptedStoryteller, StorytellerState>();
  let triggers = false;
  const invokers = new WeakMap<
    StorytellerState,
    Pick<StepInvocationService, 'prepareWire' | 'invoke'>
  >();

  const invokerOf = (state: StorytellerState) => {
    let invoker = invokers.get(state);
    if (invoker === undefined) {
      invoker = scriptedInvoker(state);
      invokers.set(state, invoker);
    }
    return invoker;
  };

  /** The scripted model of both modes over one invoker, each on its mode's route. */
  const modelsOver = (invoker: WriterModel['invoker']): WriterModels => ({
    live: modelOver(invoker, 'live'),
    scripted: modelOver(invoker, 'scripted'),
  });
  const modelOver = (
    invoker: WriterModel['invoker'],
    mode: Mode,
  ): WriterModel => ({
    invoker,
    route: toReservationRoute(env.workerRoutes[mode]),
    quote: () => 100_000n,
    prices: {
      inputMicrousdPerMillionTokens: '150000',
      outputMicrousdPerMillionTokens: '600000',
    },
  });
  let bound: StorytellerState | undefined;

  let refusesSettlement = false;
  const real = createUsageServices();
  /** Usage, refusing once the settlement of a call whose outcome the script leaves unknown (MEX-16). */
  const usage: UsageServices = {
    ...real,
    settlement: {
      recordEffect: (...asked) => real.settlement.recordEffect(...asked),
      settleAttempt: (...asked) => {
        if (refusesSettlement) {
          refusesSettlement = false;
          return Promise.resolve({
            status: 'denied',
            reason: 'not_authorized',
          });
        }
        return real.settlement.settleAttempt(...asked);
      },
      claimReconciliations: (...asked) =>
        real.settlement.claimReconciliations(...asked),
      correctAttempt: (...asked) => real.settlement.correctAttempt(...asked),
      postponeReconciliation: (...asked) =>
        real.settlement.postponeReconciliation(...asked),
    },
  };

  /** The scripted invoker with the fault of one run applied around its sends. */
  function faulted(
    base: Pick<StepInvocationService, 'prepareWire' | 'invoke'>,
    state: StorytellerState,
    fault: Fault | undefined,
    cancel: () => void,
  ): Pick<StepInvocationService, 'prepareWire' | 'invoke'> {
    let unsentProven = false;
    let injected = false;
    return {
      async prepareWire(request) {
        if (unsentProven) {
          throw new FaultInjected(fault ?? { at: 'unsent', call: 0 });
        }
        const wire = await base.prepareWire(request);
        const index = register(state, wire.bytes);
        if (fault?.at === 'before_send' && fault.call === index + 1) {
          throw new FaultInjected(fault);
        }
        if (
          fault?.at === 'before_authorize' &&
          fault.call === index + 1 &&
          !injected
        ) {
          injected = true;
          await fault.run();
        }
        return wire;
      },
      async invoke(request, ctx) {
        const wire = await base.prepareWire(request);
        const index = register(state, wire.bytes);
        if (fault?.at === 'unsent' && fault.call === index + 1) {
          // The permit is withheld, so Models itself proves the call unsent; the next try stops the run.
          unsentProven = true;
          return base.invoke(request, { ...ctx, consume: () => false });
        }
        const outcome = await base.invoke(request, ctx);
        refusesSettlement =
          state.steps[state.wires[index]?.step ?? 0]?.kind ===
          'unknown_outcome';
        if (fault?.at === 'after_send' && fault.call === index + 1) {
          throw new FaultInjected(fault);
        }
        if (fault?.at === 'cancel' && fault.afterCall === index + 1) {
          cancel();
        }
        if (fault?.at === 'after_answer' && fault.call === index + 1) {
          await fault.run();
        }
        return outcome;
      },
    };
  }

  const driver = {
    /** Durable runs: serves every attempt from this script until another is bound (else the latest). */
    bind(storyteller: ScriptedStoryteller): void {
      bound = states.get(storyteller);
    },

    /** Durable runs: a writer whose model transport follows the bound, or the latest, script. */
    passageWriter(): WritePassageService {
      const current = () => {
        const state = bound ?? latest;
        if (state === undefined) {
          throw new Error('harness: no storyteller was made');
        }
        return Promise.resolve(invokerOf(state));
      };
      return createStoryPlayWorkerServices(
        { ...env.config, usage },
        modelsOver({
          prepareWire: async (request) =>
            (await current()).prepareWire(request),
          invoke: async (request, ctx) =>
            (await current()).invoke(request, ctx),
        }),
        env.preview,
      ).writePassage;
    },

    storyteller(steps: readonly ScriptedStep[]): ScriptedStoryteller {
      latest = newStoryteller(steps, (ms) => {
        env.clock.advance(ms);
      });
      states.set(latest, latest);
      // A script made after a bind serves the attempts that follow (an earlier case's bind is spent).
      bound = undefined;
      return latest;
    },

    async runAttempt(
      attemptId: string,
      storyteller: ScriptedStoryteller,
      fault?: Fault,
      options?: { readonly execution?: string },
    ): Promise<AttemptEnd> {
      const state = states.get(storyteller);
      if (state === undefined) {
        throw new Error(
          'harness: the storyteller was not made by `storyteller`',
        );
      }
      const controller = new AbortController();
      if (options?.execution !== undefined) {
        // The attempt already runs under its own execution; the named one is another.
        const { operations, attempts } = createAttemptEndServices(env.config);
        await new BeginAttemptService(
          env.db,
          operations,
          attempts,
          modelsOver(invokerOf(state)),
        ).begin(attemptId, `execution-${attemptId}`);
      }
      if (!triggers) {
        await installFaultTriggers(env);
        triggers = true;
      }
      await env.sql('delete from harness_fault');
      if (fault?.at === 'record_input_fails' || fault?.at === 'tool_unknown') {
        await env.sql(
          `insert into harness_fault (kind, call) values ($1, $2)`,
          [fault.at, fault.call],
        );
      } else if (
        fault?.at === 'before_publish_commit' ||
        fault?.at === 'after_seal'
      ) {
        await env.sql(
          `insert into harness_fault (kind, call) values ($1, null)`,
          [fault.at],
        );
      }
      const invoker = faulted(invokerOf(state), state, fault, () => {
        controller.abort();
      });
      const db =
        fault?.at === 'seal_unacknowledged' ? losingTheSeal(env.db) : env.db;
      const { writePassage: writer } = createStoryPlayWorkerServices(
        { ...env.config, usage, db },
        modelsOver(invoker),
        env.preview,
      );
      try {
        const end = await writer.write({
          attemptId,
          executionRef: options?.execution ?? `execution-${attemptId}`,
          signal: controller.signal,
        });
        return await endOf(env, attemptId, end);
      } catch (error) {
        if (
          error instanceof FaultInjected ||
          (fault !== undefined && DATABASE_FAULTS.has(fault.at))
        ) {
          return { state: 'interrupted' };
        }
        throw error;
      } finally {
        await env.sql('delete from harness_fault');
      }
    },

    async recover(engine?: RecoverOptions): Promise<void> {
      const entry = await loadRecovery();
      const ended = engine?.executionEnded;
      let answer: 'ended' | 'running' | 'unknown' = 'unknown';
      if (ended === true) {
        answer = 'ended';
      } else if (ended === false) {
        answer = 'running';
      }
      const examined = engine?.examined ?? [];
      await entry.recoverAttempts({
        config: env.config,
        attemptEnds: createAttemptEndServices(env.config),
        lookupExecution: ({ attemptId }) => {
          examined.push(attemptId);
          return engine?.lookup?.(attemptId) ?? Promise.resolve(answer);
        },
        startAttempt: (attemptId) => {
          examined.push(attemptId);
          return env.startAttempt(attemptId);
        },
        ...(engine?.rows === undefined
          ? {}
          : { limits: { rows: engine.rows } }),
        ...(engine?.signal === undefined ? {} : { signal: engine.signal }),
      });
    },

    /** A prompt story at passage `passages`, made through the public commands and scripted attempts. */
    async startedStory(
      owner: Participant,
      passages = 1,
      mode: Mode = 'scripted',
    ): Promise<{ readonly storyId: string }> {
      const run = async (before: number) => {
        const attemptId = env.started[before];
        if (env.started.length !== before + 1 || attemptId === undefined) {
          throw new Error(
            'startedStory: the command started no single attempt',
          );
        }
        const end = await driver.runAttempt(
          attemptId,
          driver.storyteller(submittingSteps(`Passage ${String(before + 1)}.`)),
        );
        if (end.state !== 'published') {
          const [row] = await env.sql(
            'select failure_reason from story_attempt where id = $1',
            [attemptId],
          );
          throw new Error(
            `startedStory: the attempt ended ${end.state} (${String(row?.failure_reason)})`,
          );
        }
      };
      const first = await env.play.start(owner, {
        clientKey: randomUUID(),
        mode,
        maximum: env.maximumCap(mode),
        prompt: 'A lighthouse keeper finds a door.',
      });
      if (isRefusal(first)) {
        throw new Error(`startedStory: refused ${first.refused}`);
      }
      const { storyId } = first;
      let count = env.started.length - 1;
      if (passages >= 1) {
        await run(count);
      }
      for (let passage = 2; passage <= passages; passage += 1) {
        count = env.started.length;
        const chosen = await env.play.choose(owner, {
          storyId,
          passage: passage - 1,
          option: 0,
          maximum: await env.maximumFor(owner, storyId),
        });
        if (isRefusal(chosen)) {
          throw new Error(`startedStory: choose refused ${chosen.refused}`);
        }
        await run(count);
      }
      return { storyId };
    },
  };
  return driver;
}

/** A write of the passage file, then a submission of it. */
function submittingSteps(text: string): ScriptedStep[] {
  return [
    {
      kind: 'tools',
      calls: [
        { name: 'write_file', input: { path: 'passage.md', content: text } },
      ],
    },
    {
      kind: 'tools',
      calls: [
        {
          name: 'submit',
          input: {
            passage: { file: 'passage.md' },
            options: [{ label: 'Wait' }, { label: 'Go' }],
            publish: [],
            remove: [],
            atHand: [],
          },
        },
      ],
    },
  ];
}
