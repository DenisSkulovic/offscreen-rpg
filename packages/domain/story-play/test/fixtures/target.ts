import type { StoryPlayConfig } from '../../src/story-play-config.types.js';
// The target public surface of Story Play,
// written as types so the specification tests compile before the package provides it.
// Construction replaces this file with re-exports from the package's own entries.

export type Microusd = string;
export interface Actor {
  readonly userId: string;
}

export const STORY_PLAY_REFUSAL_CODES = [
  'invalid_request',
  'not_found',
  'profile_unavailable',
  'start_conflict',
  'mode_unavailable',
  'inspection_unavailable',
  'already_chosen',
  'out_of_date',
  'not_offered',
  'maximum_changed',
  'allowance_used_up',
  'writing_unavailable',
  'writing_paused',
  'not_retryable',
  'being_written',
  'decision_open',
  'setup_too_large',
] as const;
export type RefusalCode = (typeof STORY_PLAY_REFUSAL_CODES)[number];

export type Refusal =
  | {
      readonly refused: Exclude<RefusalCode, 'maximum_changed'>;
    }
  | { readonly refused: 'maximum_changed'; readonly maximum: Microusd };

export type Result<T> = T | Refusal;

export type Mode = 'live' | 'scripted';
export type Activity =
  | 'orienting'
  | 'researching'
  | 'reading'
  | 'drafting'
  | 'revising'
  | 'submitting';
export type FailureReason =
  | 'work_limit'
  | 'deadline'
  | 'invalid_proposal'
  | 'model_failure'
  | 'cancelled';

export interface Option {
  readonly label: string;
  readonly risk?: string;
}

export type StepState =
  | { readonly state: 'writing'; readonly activity: Activity }
  | {
      readonly state: 'failed';
      readonly reason: FailureReason;
      /** Absent for a setup that may not be tried again (SP-373). */
      readonly retry?: {
        readonly attemptId: string;
        readonly maximum: Microusd;
      };
    };

/** SP-164: stored content is present (possibly empty), erased or corrupt; nothing is reconstructed. */
export type ContentState = 'present' | 'erased' | 'corrupt';

/** SP-390: an option as a read gives it. */
export type ReadOption = Option & {
  readonly style?: Readonly<Record<string, unknown>>;
};

export interface Passage {
  readonly number: number;
  readonly title?: string;
  /** Empty unless `content` is `present`. */
  readonly text: string;
  readonly content: ContentState;
  readonly options: readonly ReadOption[];
  readonly chosen?: number;
  /** SP-390: absent is neutral. */
  readonly scene?: Readonly<Record<string, string>>;
  readonly profile: { readonly id: string; readonly revision: number };
  readonly edition: number;
  readonly publishedAt: string;
  /** SP-213: absent when the story's mode has no generator. */
  readonly illustration?:
    | { readonly state: 'none' | 'failed'; readonly maximum: Microusd }
    | { readonly state: 'pending' }
    | {
        readonly state: 'shown';
        readonly width: number;
        readonly height: number;
      };
}

export interface StoryView {
  readonly storyId: string;
  readonly title: string;
  readonly mode: Mode;
  readonly passage: Passage | null;
  readonly continuation: StepState | null;
  readonly next: {
    readonly maximum: Microusd;
  } | null;
  /** SP-373: there until the story begins. */
  readonly setup?: {
    /** The number of the current setup. */
    readonly current: number | null;
    readonly decisionOpen: boolean;
    /** What each possible command names; a command that is not possible is absent. */
    readonly commands: {
      readonly requestSetup?: {
        readonly stepId: string;
        readonly revision: number;
        readonly maximum: Microusd;
      };
      readonly changePrompt?: { readonly revision: number };
      readonly keepSetup?: {
        readonly setup: number;
        readonly revision: number;
      };
      readonly beginStory?: {
        readonly setup: number;
        readonly revision: number;
        readonly maximum: Microusd;
      };
    };
  };
}

/** SP-383: the current Story Prompt and, while a decision is open, the one to go back to. */
export interface StoryPrompts {
  readonly current: { readonly revision: number; readonly prompt: string };
  readonly earlier?: { readonly revision: number; readonly prompt: string };
}

/** Until the story begins, a start and the list tell its setup apart (SP-378). */
export type SetupState = 'being_set_up' | 'set_up' | 'setup_failed';

export interface PassageSummary {
  readonly number: number;
  readonly title?: string;
  readonly preview: string;
  readonly options: readonly ReadOption[];
  readonly publishedAt: string;
}

export interface StorySummary {
  readonly storyId: string;
  readonly title: string;
  readonly profileName?: string;
  readonly state: 'being_started' | 'opening_failed' | 'playable' | SetupState;
  readonly retry?: { readonly attemptId: string; readonly maximum: string };
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly next?: string;
}

export interface LibraryEntry {
  readonly documentId: string;
  readonly path: string;
  /** Document Collections' version id (DC-45). */
  readonly versionId: string;
  /** Whether the document is at hand after that passage (SP-162). */
  readonly atHand: boolean;
}
export interface LibraryDocument {
  readonly documentId: string;
  readonly path: string;
  readonly versionId: string;
  readonly text: string;
  readonly content: ContentState;
}

export interface StartInput {
  readonly clientKey: string;
  readonly mode: Mode;
  readonly maximum: Microusd;
  readonly prompt: string;
  readonly profile?: { readonly id: string; readonly revision: number };
  readonly storytellerPrompt?: string;
  readonly references?: readonly string[];
  readonly inspect?: true;
}

export type StartState =
  | { readonly state: 'not_found' }
  | {
      readonly state: 'being_started' | 'failed' | 'playable' | SetupState;
      readonly storyId: string;
      readonly step?: StepState;
    };

export interface StoryPlay {
  start(
    actor: Actor,
    input: StartInput,
  ): Promise<
    Result<{
      readonly storyId: string;
      readonly stepId: string | null;
      readonly replayed: boolean;
    }>
  >;
  readStart(actor: Actor, clientKey: string): Promise<StartState>;
  readStartOffer(
    actor: Actor,
    mode: Mode,
  ): Promise<
    Result<{
      readonly maximum: Microusd;
    }>
  >;
  choose(
    actor: Actor,
    input: {
      readonly storyId: string;
      readonly passage: number;
      readonly option: number;
      readonly maximum: Microusd;
    },
  ): Promise<Result<{ readonly stepId: string; readonly replayed: boolean }>>;
  requestSetup(
    actor: Actor,
    input: {
      readonly storyId: string;
      readonly stepId: string;
      readonly revision: number;
      readonly maximum: Microusd;
    },
  ): Promise<Result<{ readonly stepId: string; readonly replayed: boolean }>>;
  changePrompt(
    actor: Actor,
    input: {
      readonly storyId: string;
      readonly revision: number;
      readonly prompt: string;
    },
  ): Promise<Result<{ readonly revision: number }>>;
  keepSetup(
    actor: Actor,
    input: {
      readonly storyId: string;
      readonly setup: number;
      readonly revision: number;
    },
  ): Promise<Result<{ readonly setup: number }>>;
  beginStory(
    actor: Actor,
    input: {
      readonly storyId: string;
      readonly setup: number;
      readonly revision: number;
      readonly maximum: Microusd;
    },
  ): Promise<Result<{ readonly stepId: string; readonly replayed: boolean }>>;
  retry(
    actor: Actor,
    input: {
      readonly storyId: string;
      readonly attemptId: string;
      readonly maximum: Microusd;
    },
  ): Promise<
    Result<{ readonly attemptId: string; readonly replayed: boolean }>
  >;
  requestIllustration(
    actor: Actor,
    input: {
      readonly storyId: string;
      readonly passage: number;
      readonly maximum?: Microusd;
    },
  ): Promise<
    Result<{ readonly illustrationId: string; readonly replayed: boolean }>
  >;
  readIllustration(
    actor: Actor,
    at: { readonly storyId: string; readonly passage: number },
  ): Promise<
    Result<
      | { readonly bytes: Uint8Array; readonly contentType: string }
      | { readonly unchanged: true }
    >
  >;
  readStory(actor: Actor, storyId: string): Promise<Result<StoryView>>;
  readPrompts(actor: Actor, storyId: string): Promise<Result<StoryPrompts>>;
  listStories(
    actor: Actor,
    cursor?: string,
  ): Promise<Result<Page<StorySummary>>>;
  listPassages(
    actor: Actor,
    storyId: string,
    before?: string,
  ): Promise<Result<Page<PassageSummary>>>;
  readPassage(
    actor: Actor,
    storyId: string,
    number: number,
  ): Promise<Result<Passage>>;
  readLibrary(
    actor: Actor,
    at: { storyId: string; passage: number; cursor?: string },
  ): Promise<Result<Page<LibraryEntry>>>;
  readLibraryDocument(
    actor: Actor,
    at: {
      storyId: string;
      passage: number;
      documentId: string;
      versionId?: string;
    },
  ): Promise<Result<LibraryDocument>>;
  /** A document's versions up to that passage, oldest first (SP-96). */
  readLibraryHistory(
    actor: Actor,
    at: { storyId: string; passage: number; documentId: string },
  ): Promise<
    Result<readonly { readonly versionId: string; readonly passage: number }[]>
  >;
  /** Trusted operation, called by the story's erasure (SP-130, SP-131). */
  eraseStory(storyId: string): Promise<void>;
  subscribe(
    actor: Actor,
    storyId: string,
    signal: AbortSignal,
  ): Promise<Result<AsyncIterable<{ readonly storyId: string }>>>;
}

export interface StepPolicy {
  readonly cap: Microusd;
  readonly steps: number;
  readonly toolCalls: number;
  readonly tokens: number;
  readonly deadlineMs: number;
}
export interface ExecutionPolicy {
  readonly setup: Readonly<Record<Mode, StepPolicy>>;
  readonly opening: Readonly<Record<Mode, StepPolicy>>;
  readonly continuation: Readonly<Record<Mode, StepPolicy>>;
}

/** One attempt-end report, as the host receives it (SP-224). */
export interface AttemptEndReport {
  readonly storyId: string;
  readonly attemptId: string;
  readonly stepKind: string;
  readonly mode: string;
  readonly outcome: string;
  readonly reason?: string;
  readonly modelCalls?: number;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly costUsd?: number;
  readonly costEstimatedCalls?: number;
  readonly toolCalls?: number;
  readonly refusedCalls?: number;
}

/** Submission the Storyteller's `submit` tool takes (E1-INTERFACE, SP-61). */
export interface Proposal {
  readonly passage: { readonly file: string } | { readonly text: string };
  readonly title?: string;
  readonly options: readonly Option[];
  readonly publish: readonly {
    readonly file?: string;
    readonly from?: string;
    readonly path: string;
  }[];
  readonly remove: readonly string[];
  readonly atHand: readonly string[];
}

export type StorytellerTool =
  | 'library_list'
  | 'library_search'
  | 'library_read'
  | 'library_history'
  | 'passage_read'
  | 'list_files'
  | 'read_file'
  | 'grep'
  | 'write_file'
  | 'edit_file'
  | 'move_file'
  | 'delete'
  | 'submit';

/** Development inspection (SP-140 to SP-143); exists only in the development deployment. */
export interface DiffLine {
  readonly kind: 'same' | 'added' | 'removed';
  readonly line: string;
}
export interface InspectionStep {
  readonly stepId: string;
  readonly mode: string;
  readonly configuration: {
    readonly revision: number;
    readonly profile: { readonly id: string; readonly revision: number } | null;
  };
  readonly passage: number | null;
  readonly attempts: readonly {
    readonly attemptId: string;
    readonly state: string;
    readonly failure: string | null;
    readonly coverage: {
      readonly calls: 'recorded' | 'not applicable';
      readonly toolCalls: 'recorded' | 'not applicable';
    };
    readonly calls: readonly {
      readonly input: string;
      readonly inputContent: ContentState;
      readonly output: string | null;
      readonly outputContent: ContentState | null;
    }[];
    readonly toolCalls: readonly {
      readonly name: string;
      readonly state: 'applied' | 'not_invoked' | 'unknown';
    }[];
    /** What the attempt's proposal publishes, and what it has spent. */
    readonly published: readonly {
      readonly path: string;
      readonly version: number;
    }[];
    readonly expense: Microusd;
  }[];
  readonly workspace: readonly {
    readonly path: string;
    readonly revision: number;
    readonly text: string;
    readonly content: ContentState;
    readonly diff: readonly DiffLine[] | null;
  }[];
}
export interface PreviewBatch {
  readonly step: number;
  readonly from: number;
  readonly to: number;
  readonly text: string;
}
export interface PublishedChanges {
  readonly items: readonly {
    readonly documentId: string;
    readonly kind: 'added' | 'removed' | 'replaced';
    readonly before: string | null;
    readonly after: string | null;
  }[];
  readonly next?: string;
}
export type InspectionEvent =
  | {
      readonly type: 'ready';
      readonly storyId: string;
      readonly developerId: string;
    }
  | { readonly type: 'changed' };
export interface Inspection {
  listSteps(
    developer: Actor,
    storyId: string,
  ): Promise<Result<readonly InspectionStep[]>>;
  preview(
    developer: Actor,
    attemptId: string,
    signal: AbortSignal,
  ): Promise<Result<AsyncIterable<PreviewBatch>>>;
  listChanges(
    developer: Actor,
    storyId: string,
    passage: number,
    cursor?: string,
  ): Promise<Result<PublishedChanges>>;
  events(
    developer: Actor,
    storyId: string,
    signal: AbortSignal,
  ): Promise<Result<AsyncIterable<InspectionEvent>>>;
}
interface RootEntry {
  readonly createStoryPlay: (config: StoryPlayConfig) => Built;
  /** The package's own development inspection for this configuration; null in a release. */
  readonly createInspecting: (
    config: StoryPlayConfig,
  ) => (Inspection & PreviewIntake) | null;
}

interface ProposalEntry {
  /** Unit-level check of a proposal against SP-61, SP-62 and SP-192, SP-193. */
  readonly checkProposal: (
    input: unknown,
  ) =>
    | { readonly ok: true; readonly proposal: Proposal }
    | { readonly ok: false; readonly problems: readonly string[] };
  /** SP-92: the activity a sequence of tool calls shows. */
  readonly toActivity: (calls: readonly StorytellerTool[]) => Activity;
}

const NOT_BUILT =
  'not built: the renewed Story Play surface does not exist yet';

function provides<T extends object>(
  entry: object,
  names: readonly (keyof T & string)[],
): entry is T {
  return names.every(
    (name) => name in entry && typeof Reflect.get(entry, name) === 'function',
  );
}

/** Where an inspection takes the previews of the writing processes. */
interface PreviewIntake {
  receivePreviews(source: {
    subscribePattern(
      pattern: string,
      listener: (
        message: string | undefined,
        channel: string | undefined,
      ) => void,
    ): Promise<() => Promise<void>>;
  }): Promise<() => Promise<void>>;
}

/** The services the root entry's create function returns, in the types the cases are written in. */
export interface Built {
  readonly commands: Pick<
    StoryPlay,
    | 'start'
    | 'choose'
    | 'retry'
    | 'requestSetup'
    | 'changePrompt'
    | 'keepSetup'
    | 'beginStory'
  >;
  readonly reading: Pick<
    StoryPlay,
    | 'readStart'
    | 'readStory'
    | 'readPrompts'
    | 'listStories'
    | 'listPassages'
    | 'readPassage'
  > & {
    readStartOffer(
      mode: unknown,
    ): Awaited<ReturnType<StoryPlay['readStartOffer']>>;
  };
  readonly library: {
    readonly listForParticipant: StoryPlay['readLibrary'];
    readonly readForParticipant: StoryPlay['readLibraryDocument'];
    readonly readHistory: StoryPlay['readLibraryHistory'];
  };
  readonly illustrations: {
    readonly request: StoryPlay['requestIllustration'];
    readonly readImage: StoryPlay['readIllustration'];
  };
  readonly progress: Pick<StoryPlay, 'subscribe'>;
  readonly erasure: { erase(storyId: string): Promise<void> };
  readonly inspection: (Inspection & PreviewIntake) | null;
}

interface PackageEntry {
  readonly createStoryPlay: (config: StoryPlayConfig) => Built;
}

/** Only the user id of an actor is used, as a host passes it on. */
const toActor = ({ userId }: Actor): Actor => ({ userId });

/** The package's services under the names the specification cases call them by. */
export function asStoryPlay(built: Built): StoryPlay {
  const { commands, reading, library, illustrations, progress } = built;
  return {
    start: (actor, input) => commands.start(toActor(actor), input),
    choose: (actor, input) => commands.choose(toActor(actor), input),
    retry: (actor, input) => commands.retry(toActor(actor), input),
    requestSetup: (actor, input) =>
      commands.requestSetup(toActor(actor), input),
    changePrompt: (actor, input) =>
      commands.changePrompt(toActor(actor), input),
    keepSetup: (actor, input) => commands.keepSetup(toActor(actor), input),
    beginStory: (actor, input) => commands.beginStory(toActor(actor), input),
    readStart: (actor, key) => reading.readStart(toActor(actor), key),
    readStartOffer: (_actor, mode) =>
      Promise.resolve(reading.readStartOffer(mode)),
    readStory: (actor, id) => reading.readStory(toActor(actor), id),
    readPrompts: (actor, id) => reading.readPrompts(toActor(actor), id),
    listStories: (actor, cursor) => reading.listStories(toActor(actor), cursor),
    listPassages: (actor, id, before) =>
      reading.listPassages(toActor(actor), id, before),
    readPassage: (actor, id, number) =>
      reading.readPassage(toActor(actor), id, number),
    requestIllustration: (actor, input) =>
      illustrations.request(toActor(actor), input),
    readIllustration: (actor, at) =>
      illustrations.readImage(toActor(actor), at),
    readLibrary: (actor, at) => library.listForParticipant(toActor(actor), at),
    readLibraryDocument: (actor, at) =>
      library.readForParticipant(toActor(actor), at),
    readLibraryHistory: (actor, at) => library.readHistory(toActor(actor), at),
    eraseStory: (storyId) => built.erasure.erase(storyId),
    subscribe: (actor, id, signal) =>
      progress.subscribe(toActor(actor), id, signal),
  };
}

/** Loads the package's root entry; fails each test that needs it until construction provides it. */
export async function loadStoryPlay(): Promise<RootEntry> {
  const entry: object = await import('../../src/index.js');
  if (!provides<PackageEntry>(entry, ['createStoryPlay'])) {
    throw new Error(NOT_BUILT);
  }
  return {
    ...entry,
    createInspecting: (config) => entry.createStoryPlay(config).inspection,
  };
}

/** Loads the proposal rules from the `./schemas` entry. */
export async function loadProposalRules(): Promise<ProposalEntry> {
  const entry: object = await import('../../src/schemas/index.js');
  if (!provides<ProposalEntry>(entry, ['checkProposal', 'toActivity'])) {
    throw new Error(NOT_BUILT);
  }
  return entry;
}

export function isRefusal<T>(value: Result<T>): value is Refusal {
  return typeof value === 'object' && value !== null && 'refused' in value;
}
