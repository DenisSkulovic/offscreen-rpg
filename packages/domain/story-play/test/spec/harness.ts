// Integration and durable harness for the Story Play specification tests
// (work/open/story-play-renewal/VERIFICATION.md#harness-testspecharnessts).
// Its signatures are the contract the tests use; construction writes the bodies.
// Until then every helper fails its test with the same not-built reason.
import type { Db } from '@offscreen/db';
import type {
  Actor,
  ExecutionPolicy,
  Inspection,
  Microusd,
  Mode,
  Option,
  Proposal,
  StoryPlay,
  StorytellerTool,
} from './target.js';

export interface Participant extends Actor {
  /** Grants or revokes Entitlements' `live_writing` for this user. */
  setLiveWriting(held: boolean): Promise<void>;
  /** Sets the remaining Usage allowance of the user's account. */
  setAllowance(amount: Microusd): Promise<void>;
  /** Uses up the user's daily steps elsewhere. */
  useUpDailySteps(): Promise<void>;
}

export interface ProfileRevision {
  readonly id: string;
  readonly revision: number;
  readonly instructions: string;
  readonly inventionPermission: string;
}

export interface ParticipantOptions {
  readonly allowance?: Microusd;
  readonly liveWriting?: boolean;
  readonly dailySteps?: number;
}

/** One scripted model step: the tool calls the model asks for, or a fault. */
export type ScriptedStep =
  | {
      readonly kind: 'tools';
      readonly calls: readonly {
        readonly name: StorytellerTool;
        readonly input: unknown;
      }[];
    }
  | { readonly kind: 'unknown_outcome' }
  | { readonly kind: 'failure' }
  | { readonly kind: 'lost_response' }
  | { readonly kind: 'conflicting_effect_ids' }
  /** The supplier's committed result differs from the one delivered (SP-66). */
  | { readonly kind: 'different_committed_result' }
  /** Advances the harness clock before this model step answers (deadlines, SP-46, SP-65). */
  | { readonly kind: 'advance_clock'; readonly ms: number };

export interface ScriptedStoryteller {
  readonly steps: readonly ScriptedStep[];
  /** Every model input the transport received, decoded, in order. */
  readonly requests: readonly ModelRequest[];
  /** How many times each request was sent on the wire, by request index. */
  readonly sends: readonly number[];
}

export interface ModelRequest {
  readonly system: string;
  readonly messages: readonly {
    readonly role: string;
    readonly content: string;
  }[];
  readonly tools: readonly string[];
}

export type Fault =
  | { readonly at: 'before_send'; readonly call: number }
  | { readonly at: 'after_send'; readonly call: number }
  | { readonly at: 'after_seal' }
  | { readonly at: 'before_publish_commit' }
  | { readonly at: 'cancel'; readonly afterCall: number }
  /** The tool call's effect is applied but its acknowledgement is lost (SP-57). */
  | { readonly at: 'tool_unknown'; readonly call: number }
  /** Recording the model call's exact input fails (SP-59). */
  | { readonly at: 'record_input_fails'; readonly call: number };

export type AttemptEnd =
  | { readonly state: 'published'; readonly passage: number }
  | { readonly state: 'failed'; readonly reason: string }
  | { readonly state: 'held' }
  | { readonly state: 'fenced' }
  | { readonly state: 'interrupted' };

export interface Harness {
  readonly play: StoryPlay;
  readonly db: Db;
  /** Attempt ids passed to `startAttempt`, in order. */
  readonly started: readonly string[];
  /** Story ids passed to `notify`, in order. */
  readonly notices: readonly string[];
  /** Captured log lines of the whole run. */
  readonly logs: readonly string[];
  readonly clock: { now(): Date; advance(ms: number): void };
  readonly policy: ExecutionPolicy;
  participant(options?: ParticipantOptions): Promise<Participant>;
  /** Adds a member with the given capabilities through Stories. */
  addMember(
    storyId: string,
    owner: Actor,
    capabilities: readonly ('read' | 'play')[],
  ): Promise<Participant>;
  removeMember(storyId: string, owner: Actor, member: Actor): Promise<void>;
  /**
   * A scripted Storyteller. An attempt that nothing binds a script to (one started by recovery)
   * runs on the most recently created one.
   */
  storyteller(steps: readonly ScriptedStep[]): ScriptedStoryteller;
  /** Runs one attempt to its end, or to the injected fault, as its execution would. */
  /**
   * Runs one attempt to its end, or to the injected fault, as its execution would. A fault's `call`
   * is 1-based; `before_send` call N leaves calls 1 to N-1 and their effects committed;
   * `after_seal` leaves the attempt sealed and unpublished, ending `interrupted`. Run again on
   * the same attempt after `interrupted`, it resumes that attempt. `execution` names another
   * execution reference than the attempt's own (SP-51).
   */
  runAttempt(
    attemptId: string,
    storyteller: ScriptedStoryteller,
    fault?: Fault,
    options?: { readonly execution?: string },
  ): Promise<AttemptEnd>;
  /** Runs one recovery pass. `executionEnded: true` is the engine affirming no execution runs. */
  recover(engine?: {
    readonly executionEnded?: boolean | 'unknown';
  }): Promise<void>;
  /** A prompt story already at passage `passages`, made through the public commands. */
  startedStory(
    owner: Participant,
    passages?: number,
    mode?: Mode,
  ): Promise<{ readonly storyId: string }>;
  /** Read-only SQL for statements about stored data. */
  rows<T = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<readonly T[]>;
  /** The maximum the story view currently shows for the next step. */
  maximumFor(actor: Actor, storyId: string): Promise<Microusd>;
  /** An exact prepared-experience pin from the harness release; `stale` names a superseded one. */
  preparedPin(options?: {
    readonly stale?: boolean;
    readonly customizable?: readonly string[];
  }): string;
  /** Publishes a new revision of the story's profile instructions or route after admission (SP-52). */
  reviseProfile(storyId: string): Promise<void>;
  /** The development inspection surface with `developer` allowlisted, or null outside development. */
  inspection(developer: Actor): Inspection | null;
  /** Inspection audit events, in order. */
  readonly audits: readonly {
    readonly developer: string;
    readonly storyId: string;
    readonly granted: boolean;
  }[];
  /** Usage's record of the attempt's operation: state, cap, the amount charged to the participant (zero for a failed operation, SP-45), releases and send permissions. */
  operationOf(attemptId: string): Promise<{
    readonly state: 'open' | 'delivered' | 'failed';
    readonly cap: Microusd;
    readonly charged: Microusd;
    readonly releases: number;
    readonly sendPermits: number;
  } | null>;
  /** The current `novelist` revision, or a selectable profile revision owned by `actor`. */
  novelist(): Promise<ProfileRevision>;
  profile(actor: Actor): Promise<ProfileRevision>;
  /** A Library the actor may name as a reference; `publish` adds a document to it later. */
  referenceLibrary(actor: Actor): Promise<{
    readonly libraryId: string;
    publish(path: string, text: string): Promise<void>;
  }>;
  /** Publishes a new release of the experience behind `pin` (SP-14). */
  reviseExperience(pin: string): Promise<void>;
  /** Changes the policy cap for future admissions (SP-16, SP-22, SP-31). */
  setCap(kind: 'opening' | 'continuation', mode: Mode, cap: Microusd): void;
  /** Sets the platform spending limit for a mode; null restores it (SP-36). */
  setPlatformLimit(mode: Mode, remaining: Microusd | null): Promise<void>;
  /** Holds an authorized live operation of another story under USG-50 until released (SP-37). */
  holdLiveWriter(): Promise<{ release(): Promise<void> }>;
  /** Delivers the supplier's late evidence for one model call (1-based) of a held attempt (SP-110, SP-115). */
  deliverEvidence(
    attemptId: string,
    call: number,
    outcome: 'settled' | 'released',
  ): Promise<void>;
  /** The document id behind a Library path, including a withheld spoiler-sensitive one. */
  documentId(storyId: string, path: string): Promise<string>;
  /** Overwrites the stored content of a passage so that it fails its integrity check (SP-164). */
  corrupt(storyId: string, passage: number): Promise<void>;
  /** Activity diagnostics reported to the host (SP-182). */
  readonly diagnostics: readonly {
    readonly activity: string;
    readonly phase: 'start' | 'end';
    readonly attemptId: string;
  }[];
  /** Keeps Usage's clearance of the attempt pending until released (SP-80, SP-82). */
  holdClearance(attemptId: string): Promise<{ release(): Promise<void> }>;
  cleanup(): Promise<void>;
}

export interface ProvisionOptions {
  readonly modes?: readonly Mode[];
  readonly deployment?: 'development' | 'release';
  readonly policy?: Partial<ExecutionPolicy>;
  /** Makes `startAttempt` throw after the command commits. */
  readonly startFails?: boolean;
  /** Makes `notify` throw. */
  readonly notifyFails?: boolean;
  /** Removes the built-in `novelist` profile's current revision. */
  readonly withoutNovelist?: boolean;
  /** Makes the inspection audit write fail. */
  readonly auditFails?: boolean;
  /** Fails the start's transaction at that point (SP-15, SP-30). */
  readonly failAt?: 'after_story_insert' | 'before_operation_open';
  /** Makes the live preview sink, or the diagnostics sink, throw (SP-181, SP-182). */
  readonly previewFails?: boolean;
  readonly diagnosticsFail?: boolean;
  /** Makes Entitlements reads fail. */
  readonly entitlementsFail?: boolean;
}

/** The real workflows on the Temporal test server (VERIFICATION.md, Durable). */
export interface DurableHarness extends Harness {
  /** Starts the attempt's real workflow. */
  execute(attemptId: string, storyteller: ScriptedStoryteller): Promise<void>;
  awaitEnd(attemptId: string): Promise<AttemptEnd>;
  /** Runs the real recovery workflow once. */
  runRecovery(): Promise<void>;
  killWorker(): Promise<void>;
  restartWorker(): Promise<void>;
  /** Makes execution lookups fail (SP-111). */
  failLookups(fail: boolean): void;
  /** Makes the recovery pass stall past its run timeout (SP-114). */
  stallRecovery(stall: boolean): void;
  readonly recoveryRunTimeoutMs: number;
}

const NOT_BUILT =
  'not built: the Story Play specification harness is written with the construction';

export function provision(_options?: ProvisionOptions): Promise<Harness> {
  return Promise.reject(new Error(NOT_BUILT));
}

/** A model step calling tools. */
export function tools(
  ...calls: { readonly name: StorytellerTool; readonly input: unknown }[]
): ScriptedStep {
  return { kind: 'tools', calls };
}

export function call(name: StorytellerTool, input: unknown) {
  return { name, input };
}

/** A model step that writes the passage file and submits. */
export function submitting(
  proposal: Partial<Proposal> & { readonly text?: string },
): ScriptedStep[] {
  const text = proposal.text ?? 'The lamp gutters.';
  const options: readonly Option[] = proposal.options ?? [
    { label: 'Wait' },
    { label: 'Go' },
  ];
  return [
    tools(call('workspace_write', { path: 'passage.md', text })),
    tools(
      call('submit', {
        passage: proposal.passage ?? { file: 'passage.md' },
        ...(proposal.title === undefined ? {} : { title: proposal.title }),
        options,
        publish: proposal.publish ?? [],
        remove: proposal.remove ?? [],
        atHand: proposal.atHand ?? [],
      }),
    ),
  ];
}

export const UNKNOWN_OUTCOME: ScriptedStep = { kind: 'unknown_outcome' };
export const MODEL_FAILURE: ScriptedStep = { kind: 'failure' };
export const LOST_RESPONSE: ScriptedStep = { kind: 'lost_response' };
export const DIFFERENT_COMMITTED_RESULT: ScriptedStep = {
  kind: 'different_committed_result',
};
export const CONFLICTING_EFFECT_IDS: ScriptedStep = {
  kind: 'conflicting_effect_ids',
};

export function provisionDurable(
  _options?: ProvisionOptions,
): Promise<DurableHarness> {
  return Promise.reject(new Error(NOT_BUILT));
}
