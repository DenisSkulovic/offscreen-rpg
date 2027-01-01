// Drives one Story Play attempt, and one recovery pass, for the specification harness: the
// scripted Storyteller over Models' scripted transport, the injected faults, and the story
// helpers built on them (VERIFICATION.md, Harness: storyteller, runAttempt, recover, startedStory).
//
// The product carries no test hooks. This file creates the product's passage writer over a scripted
// model (its invoker, route, quote and prices) and calls it; faults are the invoker wrapper (before
// and after a send, cancellation) and database triggers (a failed publication, a
// tool call whose result cannot be recorded, which the turn reads as unknown).
// An injected fault is a `FaultInjected` thrown from a port; the product lets it propagate (a
// crashed execution) and the harness reports the attempt as `interrupted`.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Db } from '@offscreen/db';
import type { StepInvocationService } from '@offscreen/models/execution';
import {
  createUsageServices,
  type NamedPayer,
  type UsageServices,
} from '@offscreen/usage/composition';
import {
  createStoryPlayWorkerServices,
  type StoryPlayWorkerServices,
} from '../../src/story-play-worker.module.js';
import type { StoryHost } from '../../src/story/story-host.types.js';
import type { AttemptEnd as ProductEnd } from '../../src/writing/write-passage.service.js';
import { toModelRoute } from '@offscreen/models/schemas';
import type {
  WriterModel,
  WriterModels,
} from '../../src/story/writer-model.types.js';
import { partsOf } from './parts.js';
import type { StoryPlayConfig } from '../../src/story-play-config.types.js';
import type { WriterRoute } from '../../src/schemas/writer-routes.schema.js';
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
import { createExecutions } from './in-process-execution.js';
import { losingTheSeal, overriding } from './lost-seal.js';
import { isRefusal, type Mode, type StoryPlay } from './target.js';
import { startWithOpening } from './start-opening.js';

/** Faults that are failed database writes: the run that meets one has crashed. */
const DATABASE_FAULTS: ReadonlySet<string> = new Set([
  'before_publish_commit',
  'after_seal',
]);

export class FaultInjected extends Error {
  constructor(readonly fault: Fault) {
    super(`injected fault: ${fault.at}`);
    this.name = 'FaultInjected';
  }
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
  /** The routes the Worker's model calls reserve under; they differ from the config's only in a drift case (SP-202). */
  readonly workerRoutes: {
    readonly live: WriterRoute;
    readonly scripted: WriterRoute;
  };
  readonly play: StoryPlay;
  readonly started: readonly string[];
  readonly clock: { now(): Date; advance(ms: number): void };
  readonly startAttempt: (attemptId: string) => Promise<void>;
  readonly preview: NonNullable<StoryHost['preview']>;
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
            if tg_table_name = 'agent_tool_call' then
              if exists (select 1 from harness_fault where kind = 'tool_unknown'
                  and new.state <> 'unknown'
                  and call = (select count(*) from model_call c join story_attempt a on a.operation_id = c.operation_id where a.id = new.turn_id)) then
                raise exception 'injected failure: recording the tool result';
              end if;
            elsif exists (select 1 from harness_fault where kind in ('before_publish_commit', 'after_seal')) then
              raise exception 'injected failure: publishing';
            end if;
            return new;
          end $$`,
  );
  await env.sql(
    `drop trigger if exists harness_tool_result on agent_tool_call`,
  );
  await env.sql(
    `create trigger harness_tool_result before insert on agent_tool_call
       for each row execute function harness_fault_fires()`,
  );
  for (const table of ['story_passage', 'story_setup']) {
    await env.sql(`drop trigger if exists harness_publish on ${table}`);
    await env.sql(
      `create constraint trigger harness_publish after insert on ${table}
         deferrable initially deferred for each row execute function harness_fault_fires()`,
    );
  }
}

/** Where a process is lost: at this model call, which is 1-based. */
export interface LostProcess {
  /** The model call that the process is lost at, which is 1-based. */
  readonly call: number;
  /** With the call recorded and nothing reserved or sent, or with the request sent and no answer recorded. */
  readonly when: 'before_send' | 'after_send';
  reached(): void;
  /**
   * A lost process does nothing more, so this rejects when the case is cleaned up. It resolves
   * only where a case holds a live process at the call for a while.
   */
  readonly gone: Promise<void>;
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
  const modelsOver = (steps: WriterModel['steps']): WriterModels => ({
    live: modelOver(steps, 'live'),
    scripted: modelOver(steps, 'scripted'),
  });
  const modelOver = (steps: WriterModel['steps'], mode: Mode): WriterModel => ({
    steps,
    route: toModelRoute(env.workerRoutes[mode]),
    quote: () => 100_000n,
    maxOutputTokens: env.workerRoutes[mode].maxOutputTokensPerStep,
    prices: {
      inputMicrousdPerMillionTokens: '150000',
      outputMicrousdPerMillionTokens: '600000',
    },
  });
  let bound: StorytellerState | undefined;
  let lost: LostProcess | undefined;
  const runExecution = createExecutions();

  /** Holds the run for good at the model call it is to be lost at. */
  const loseAt = async (call: number, when: LostProcess['when']) => {
    if (lost?.call === call && lost.when === when) {
      const here = lost;
      lost = undefined;
      here.reached();
      await here.gone;
    }
  };

  let refusesSettlement = false;
  const real = createUsageServices();
  /**
   * The fault that is to happen once, after a call is recorded and before its reservation. A request
   * is prepared before its call is recorded, so the invoker alone cannot place it there.
   */
  let beforeReservation: (() => Promise<void>) | undefined;
  /** Whether the payer is an operation with a call that is recorded and not yet reserved. */
  const hasRecordedCall = async (payer: NamedPayer): Promise<boolean> =>
    typeof payer === 'object' &&
    'operationId' in payer &&
    (
      await env.sql(
        `select 1 from model_call where operation_id = $1 and state = 'recorded'`,
        [payer.operationId],
      )
    ).length > 0;
  /**
   * Usage, refusing once the settlement of a call whose outcome the script leaves unknown (MEX-73),
   * and holding the reservation of a call until the fault before it has happened.
   */
  const usage: UsageServices = {
    ...real,
    finance: overriding(real.finance, {
      financeTransaction: async (
        ...asked: Parameters<typeof real.finance.financeTransaction>
      ) => {
        const happen = beforeReservation;
        if (happen !== undefined && (await hasRecordedCall(asked[1]))) {
          beforeReservation = undefined;
          await happen();
        }
        return real.finance.financeTransaction(...asked);
      },
    }),
    settlement: {
      recordEffect: (...asked) => real.settlement.recordEffect(...asked),
      settleAttempt: (...asked) => {
        if (refusesSettlement) {
          refusesSettlement = false;
          return Promise.resolve({
            kind: 'refused',
            code: 'not_authorized',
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
          beforeReservation = () => Promise.reject(new FaultInjected(fault));
        }
        if (
          fault?.at === 'before_authorize' &&
          fault.call === index + 1 &&
          !injected
        ) {
          injected = true;
          beforeReservation = fault.run;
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

  const withPreview = (config: StoryPlayConfig): StoryPlayConfig => ({
    ...config,
    preview: env.preview,
  });

  const driver = {
    /**
     * Durable runs: serves every attempt from this script until another is bound (else the latest).
     * With `losing`, the first run that comes to that call stops there for good.
     */
    bind(storyteller: ScriptedStoryteller, losing?: LostProcess): void {
      bound = states.get(storyteller);
      lost = losing;
    },

    /** Durable runs: the Worker's services, whose model transport follows the bound, or the latest, script. */
    workerServices(): StoryPlayWorkerServices {
      const serving = () => {
        const state = bound ?? latest;
        if (state === undefined) {
          throw new Error('harness: no storyteller was made');
        }
        return state;
      };
      return createStoryPlayWorkerServices(
        withPreview({ ...env.config, usage }),
        modelsOver({
          prepareWire: async (request) => {
            const state = serving();
            const wire = await invokerOf(state).prepareWire(request);
            const call = register(state, wire.bytes) + 1;
            if (lost?.call === call && lost.when === 'before_send') {
              beforeReservation = () => loseAt(call, 'before_send');
            }
            return wire;
          },
          invoke: async (request, ctx) => {
            const state = serving();
            const invoker = invokerOf(state);
            const { bytes } = await invoker.prepareWire(request);
            const outcome = await invoker.invoke(request, ctx);
            await loseAt(register(state, bytes) + 1, 'after_send');
            return outcome;
          },
        }),
      );
    },

    storyteller(steps: readonly ScriptedStep[]): ScriptedStoryteller {
      latest = newStoryteller(steps);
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
      beforeReservation = undefined;
      const controller = new AbortController();
      if (options?.execution !== undefined) {
        // The attempt already runs under its own execution; the named one is another.
        const models = modelsOver(invokerOf(state));
        await partsOf(env.config).attempts.begin(
          { attemptId, executionRef: `execution-${attemptId}` },
          (mode) => {
            assert.ok(models[mode], `this Worker has no ${mode} route`);
          },
        );
      }
      if (!triggers) {
        await installFaultTriggers(env);
        triggers = true;
      }
      await env.sql('delete from harness_fault');
      if (fault?.at === 'tool_unknown') {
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
      const services = createStoryPlayWorkerServices(
        withPreview({ ...env.config, usage, db }),
        modelsOver(invoker),
      );
      try {
        const end = await runExecution(
          services,
          {
            attemptId,
            executionRef: options?.execution ?? `execution-${attemptId}`,
          },
          controller.signal,
        );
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
      const ended = engine?.executionEnded;
      let answer: 'ended' | 'running' | 'unknown' = 'unknown';
      if (ended === true) {
        answer = 'ended';
      } else if (ended === false) {
        answer = 'running';
      }
      const examined = engine?.examined ?? [];
      const lookupExecution: StoryHost['lookupExecution'] = ({ attemptId }) => {
        examined.push(attemptId);
        return engine?.lookup?.(attemptId) ?? Promise.resolve(answer);
      };
      // Only the attempts: without illustrations the pass has no upkeep to do.
      const { recovery } = createStoryPlayWorkerServices(
        {
          ...env.config,
          illustrations: undefined,
          lookupExecution,
          startAttempt: (attemptId) => {
            examined.push(attemptId);
            return env.startAttempt(attemptId);
          },
        },
        {},
      );
      await recovery.recover(
        engine?.rows === undefined ? {} : { rows: engine.rows },
        engine?.signal ?? new AbortController().signal,
      );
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
      const exec = async (text: string, params?: readonly unknown[]) => {
        await env.sql(text, params);
      };
      const opening = { play: env.play, exec };
      const first = await startWithOpening(opening, owner, {
        clientKey: randomUUID(),
        mode,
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
