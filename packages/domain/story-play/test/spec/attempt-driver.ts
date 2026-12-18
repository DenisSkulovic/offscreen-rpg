// Drives one Story Play attempt, and one recovery pass, for the specification harness: the
// scripted Storyteller over Models' scripted transport, the injected faults, and the story
// helpers built on them (VERIFICATION.md, Harness: storyteller, runAttempt, recover, startedStory).
//
// SURFACE NOTE (SPR-04 T03b): `target.ts` names no execution entry, so this file defines the one
// the harness drives and the attempt run (T03a) and recovery (T04) must provide from
// `src/renewal/attempt/index.js`:
//   runAttempt(ports: AttemptPorts, attemptId): Promise<AttemptEnd>
//   recoverAttempts(ports: RecoveryPorts): Promise<void>
// An injected fault is a `FaultInjected` thrown from a port; the entry lets it propagate (a crashed
// execution), and the harness reports the attempt as `interrupted`.
import { randomUUID } from 'node:crypto';
import type { Db } from '@offscreen/db';
import type { StepInvoker } from '@offscreen/models/execution';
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
  ScriptedStep,
  ScriptedStoryteller,
} from './harness.js';
import { isRefusal, type Mode, type StoryPlay } from './target.js';

export class FaultInjected extends Error {
  constructor(readonly fault: Fault) {
    super(`injected fault: ${fault.at}`);
    this.name = 'FaultInjected';
  }
}

export interface AttemptHooks {
  /** Called right after the attempt is sealed and before anything publishes. */
  afterSeal(): void | Promise<void>;
  /** Called after the tool calls of model call `call` (1-based) are applied and recorded, before they are acknowledged. */
  afterToolsApplied(call: number): void | Promise<void>;
}

export interface AttemptPorts {
  readonly db: Db;
  readonly invoker: Pick<StepInvoker, 'prepareWire' | 'invoke'>;
  readonly clock: () => Date;
  /** The execution reference the attempt binds its operation to (SP-51). */
  readonly execution: string;
  /** Aborted when the attempt is cancelled while it runs. */
  readonly signal: AbortSignal;
  readonly hooks: AttemptHooks;
  /** Best-effort report of an activity's start or end (SP-182); the attempt never lets it fail. */
  readonly diagnostics: (diagnostic: {
    readonly activity: string;
    readonly phase: 'start' | 'end';
    readonly attemptId: string;
  }) => void | Promise<void>;
  /** Best-effort live preview of model output (SP-181). */
  readonly preview: (attemptId: string, text: string) => void | Promise<void>;
}

export interface RecoveryPorts {
  readonly db: Db;
  readonly invoker: Pick<StepInvoker, 'prepareWire' | 'invoke'>;
  readonly clock: () => Date;
  /** The engine's answer about an execution reference. */
  lookupExecution(
    execution: string | null,
  ): Promise<'ended' | 'running' | 'unknown'>;
  startAttempt(attemptId: string): Promise<void>;
}

interface AttemptEntry {
  runAttempt(ports: AttemptPorts, attemptId: string): Promise<AttemptEnd>;
  recoverAttempts(ports: RecoveryPorts): Promise<void>;
}

const NOT_BUILT = 'not built: the attempt execution does not exist yet';
const ENTRY = '../../src/renewal/attempt/index.js';

function isAttemptEntry(entry: object): entry is AttemptEntry {
  return ['runAttempt', 'recoverAttempts'].every(
    (name) => typeof Reflect.get(entry, name) === 'function',
  );
}

async function loadAttempt(): Promise<AttemptEntry> {
  // A variable specifier: the entry is T03a's and may not exist while this file is typechecked.
  const specifier: string = ENTRY;
  const entry: unknown = await import(specifier);
  if (typeof entry !== 'object' || entry === null || !isAttemptEntry(entry)) {
    throw new Error(NOT_BUILT);
  }
  return entry;
}

export interface DriverEnvironment {
  readonly db: Db;
  readonly play: StoryPlay;
  readonly started: readonly string[];
  readonly clock: { now(): Date; advance(ms: number): void };
  readonly maximumCap: (mode: Mode) => string;
  readonly maximumFor: (
    actor: { userId: string },
    storyId: string,
  ) => Promise<string>;
  readonly startAttempt: (attemptId: string) => Promise<void>;
  readonly diagnostics: AttemptPorts['diagnostics'];
  readonly preview: AttemptPorts['preview'];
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
            if tg_table_name = 'story_model_call' then
              if exists (select 1 from harness_fault where kind = 'record_input_fails' and call = new.ordinal) then
                raise exception 'injected failure: recording the input';
              end if;
            elsif exists (select 1 from harness_fault where kind = 'before_publish_commit') then
              raise exception 'injected failure: before the publication commit';
            end if;
            return null;
          end $$`,
  );
  await env.sql(
    `drop trigger if exists harness_record_input on story_model_call`,
  );
  await env.sql(
    `create trigger harness_record_input before insert on story_model_call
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
    Promise<Pick<StepInvoker, 'prepareWire' | 'invoke'>>
  >();

  const invokerOf = (state: StorytellerState) => {
    let invoker = invokers.get(state);
    if (invoker === undefined) {
      invoker = scriptedInvoker(state);
      invokers.set(state, invoker);
    }
    return invoker;
  };

  /** The scripted invoker with the fault of one run applied around its sends. */
  function faulted(
    base: Pick<StepInvoker, 'prepareWire' | 'invoke'>,
    state: StorytellerState,
    fault: Fault | undefined,
    cancel: () => void,
  ): Pick<StepInvoker, 'prepareWire' | 'invoke'> {
    return {
      async prepareWire(request) {
        const wire = await base.prepareWire(request);
        const index = register(state, wire.bytes);
        if (fault?.at === 'before_send' && fault.call === index + 1) {
          throw new FaultInjected(fault);
        }
        return wire;
      },
      async invoke(request, ctx) {
        const wire = await base.prepareWire(request);
        const index = register(state, wire.bytes);
        const outcome = await base.invoke(request, ctx);
        if (fault?.at === 'after_send' && fault.call === index + 1) {
          throw new FaultInjected(fault);
        }
        if (fault?.at === 'cancel' && fault.afterCall === index + 1) {
          cancel();
        }
        return outcome;
      },
    };
  }

  const driver = {
    storyteller(steps: readonly ScriptedStep[]): ScriptedStoryteller {
      latest = newStoryteller(steps, (ms) => {
        env.clock.advance(ms);
      });
      states.set(latest, latest);
      return latest;
    },

    async runAttempt(
      attemptId: string,
      storyteller: ScriptedStoryteller,
      fault?: Fault,
      options?: { readonly execution?: string },
    ): Promise<AttemptEnd> {
      const entry = await loadAttempt();
      const state = states.get(storyteller);
      if (state === undefined) {
        throw new Error(
          'harness: the storyteller was not made by `storyteller`',
        );
      }
      const controller = new AbortController();
      if (!triggers) {
        await installFaultTriggers(env);
        triggers = true;
      }
      await env.sql('delete from harness_fault');
      if (fault?.at === 'record_input_fails') {
        await env.sql(
          `insert into harness_fault (kind, call) values ('record_input_fails', $1)`,
          [fault.call],
        );
      } else if (fault?.at === 'before_publish_commit') {
        await env.sql(
          `insert into harness_fault (kind, call) values ('before_publish_commit', null)`,
        );
      }
      const ports: AttemptPorts = {
        db: env.db,
        invoker: faulted(await invokerOf(state), state, fault, () => {
          controller.abort();
        }),
        clock: () => env.clock.now(),
        execution: options?.execution ?? `execution-${attemptId}`,
        signal: controller.signal,
        diagnostics: env.diagnostics,
        preview: env.preview,
        hooks: {
          afterSeal() {
            if (fault?.at === 'after_seal') {
              throw new FaultInjected(fault);
            }
          },
          afterToolsApplied(call) {
            if (fault?.at === 'tool_unknown' && fault.call === call) {
              throw new FaultInjected(fault);
            }
          },
        },
      };
      try {
        return await entry.runAttempt(ports, attemptId);
      } catch (error) {
        if (error instanceof FaultInjected) {
          return { state: 'interrupted' };
        }
        // A failed commit or a failed insert of an injected database fault is a crash too.
        if (
          fault !== undefined &&
          (fault.at === 'record_input_fails' ||
            fault.at === 'before_publish_commit')
        ) {
          return { state: 'interrupted' };
        }
        throw error;
      } finally {
        await env.sql('delete from harness_fault');
      }
    },

    async recover(engine?: {
      readonly executionEnded?: boolean | 'unknown';
    }): Promise<void> {
      const entry = await loadAttempt();
      const ended = engine?.executionEnded;
      let answer: 'ended' | 'running' | 'unknown' = 'unknown';
      if (ended === true) {
        answer = 'ended';
      } else if (ended === false) {
        answer = 'running';
      }
      // An attempt nothing binds a script to runs on the most recently created one.
      const state = latest ?? newStoryteller([], () => undefined);
      await entry.recoverAttempts({
        db: env.db,
        invoker: await invokerOf(state),
        clock: () => env.clock.now(),
        lookupExecution: () => Promise.resolve(answer),
        startAttempt: env.startAttempt,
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
          throw new Error(`startedStory: the attempt ended ${end.state}`);
        }
      };
      const first = await env.play.start(owner, {
        clientKey: randomUUID(),
        mode,
        maximum: env.maximumCap(mode),
        source: { kind: 'prompt', prompt: 'A lighthouse keeper finds a door.' },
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
