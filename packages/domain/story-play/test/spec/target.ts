// The target public surface of Story Play (work/open/story-play-renewal/E1-INTERFACE.md),
// written as types so the specification tests compile before the package provides it.
// Construction replaces this file with re-exports from the package's own entries.
import type { Db } from '@offscreen/db';
import type { WriterRoutes } from '../../src/schemas/writer-routes.js';

export type Microusd = string;
export interface Actor {
  readonly userId: string;
}

export const STORY_PLAY_REFUSAL_CODES = [
  'invalid_input',
  'not_found',
  'profile_unavailable',
  'experience_unavailable',
  'customization_not_offered',
  'start_conflict',
  'mode_unavailable',
  'inspection_unavailable',
  'already_chosen',
  'out_of_date',
  'not_offered',
  'maximum_changed',
  'live_writing_unavailable',
  'allowance_used_up',
  'writing_unavailable',
  'writer_busy',
  'not_retryable',
  'outcome_uncertain',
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
      readonly retry: {
        readonly attemptId: string;
        readonly maximum: Microusd;
      };
    }
  | { readonly state: 'held' };

/** SP-164: stored content is present (possibly empty), erased or corrupt; nothing is reconstructed. */
export type ContentState = 'present' | 'erased' | 'corrupt';

export interface Passage {
  readonly number: number;
  readonly title?: string;
  /** Empty unless `content` is `present`. */
  readonly text: string;
  readonly content: ContentState;
  readonly options: readonly Option[];
  readonly chosen?: number;
  readonly provenance: 'authored' | 'storyteller';
  readonly profile: { readonly id: string; readonly revision: number } | null;
  /** The effective settings the passage was written under (SP-84). */
  readonly settings: Readonly<Record<string, unknown>>;
  readonly edition: number;
  readonly publishedAt: string;
  /** SP-211: absent when the story's mode has no generator. */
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
    readonly blocked?: 'live_writing_unavailable';
  } | null;
}

export type BlockedReason = 'live_writing_unavailable' | 'writer_busy';

export interface PassageSummary {
  readonly number: number;
  readonly title?: string;
  readonly preview: string;
  readonly publishedAt: string;
}

export interface StorySummary {
  readonly storyId: string;
  readonly title: string;
  readonly profileName?: string;
  readonly state: 'being_started' | 'opening_failed' | 'playable';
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

/** The creative settings a prepared start may change: within the experience's invention ceiling and not its locks. */
export interface Customization {
  readonly overrides: Readonly<Record<string, unknown>>;
  readonly invention: Readonly<
    Record<
      'characters' | 'places' | 'groups' | 'worldElements' | 'history',
      'reference-only' | 'compatible-additions' | 'broad'
    >
  >;
  readonly inventionPreset:
    'canon-bound' | 'grounded-expansion' | 'open-world' | 'custom';
}

export type StartSource =
  | {
      readonly kind: 'prompt';
      readonly prompt: string;
      readonly profile?: { readonly id: string; readonly revision: number };
      readonly references?: readonly string[];
      readonly customization?: Customization;
    }
  | {
      readonly kind: 'prepared';
      readonly pin: string;
      readonly customization?: Customization;
    };

export interface StartInput {
  readonly clientKey: string;
  readonly mode: Mode;
  readonly maximum: Microusd;
  readonly source: StartSource;
  readonly inspect?: true;
}

export type StartState =
  | { readonly state: 'not_found' }
  | {
      readonly state: 'being_started' | 'failed' | 'held' | 'playable';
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
      readonly blocked?: BlockedReason;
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
    Result<{ readonly bytes: Uint8Array; readonly contentType: string }>
  >;
  readStory(actor: Actor, storyId: string): Promise<Result<StoryView>>;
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
  readonly opening: Readonly<Record<Mode, StepPolicy>>;
  readonly continuation: Readonly<Record<Mode, StepPolicy>>;
}

export interface StoryPlayConfig {
  readonly db: Db;
  readonly release: unknown;
  readonly policy: ExecutionPolicy;
  /** The writer routes; admission derives the operation's allocation from the mode's route (SP-202). */
  readonly routes: WriterRoutes;
  readonly modes: readonly Mode[];
  readonly deployment: 'development' | 'release';
  startAttempt(attemptId: string): Promise<void>;
  notify(storyId: string): void | Promise<void>;
  readonly clock: () => Date;
}

/** Submission the Storyteller's `submit` tool takes (E1-INTERFACE, SP-61). */
export interface Proposal {
  readonly passage: { readonly file: string } | { readonly text: string };
  readonly title?: string;
  readonly options: readonly Option[];
  readonly publish: readonly {
    readonly file: string;
    readonly path: string;
    readonly spoiler?: boolean;
  }[];
  readonly remove: readonly string[];
  readonly atHand: readonly string[];
}

export const STORYTELLER_TOOLS = [
  'library_list',
  'library_search',
  'library_read',
  'library_history',
  'passage_read',
  'list_files',
  'read_file',
  'grep',
  'write_file',
  'edit_file',
  'move_file',
  'delete',
  'skill',
  'skill_read',
  'submit',
] as const;
export type StorytellerTool = (typeof STORYTELLER_TOOLS)[number];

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
    readonly settings: Readonly<Record<string, unknown>>;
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
export interface ChangeHub {
  announce(storyId: string): void;
  announceAll(): void;
  subscribe(storyId: string, signal: AbortSignal): AsyncIterable<void>;
}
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
export interface InspectionConfig {
  readonly db: Db;
  readonly deployment: 'development' | 'release';
  readonly allowlist: readonly string[];
  /** Where attempts report previews (the hub of `createPreviewHub`). */
  readonly previews: PreviewHub;
  readonly changes: ChangeHub;
}
/** The delivery of the live previews a process receives to its inspectors. */
export interface PreviewHub {
  readonly receive: (attemptId: string, batch: PreviewBatch) => void;
  subscribe(
    attemptId: string,
    signal: AbortSignal,
    permit: () => Promise<boolean>,
  ): AsyncIterable<PreviewBatch>;
}

interface RootEntry {
  readonly createStoryPlay: (config: StoryPlayConfig) => StoryPlay;
  readonly STORY_PLAY_REFUSALS: readonly RefusalCode[];
}

interface ProposalEntry {
  /** Unit-level check of a proposal against SP-61, SP-62 and SP-192 to SP-195. */
  readonly checkProposal: (
    input: unknown,
  ) =>
    | { readonly ok: true; readonly proposal: Proposal }
    | { readonly ok: false; readonly problems: readonly string[] };
  /** SP-92: the activity a sequence of tool calls shows. */
  readonly activityOf: (calls: readonly StorytellerTool[]) => Activity;
}

const NOT_BUILT =
  'not built: the renewed Story Play surface does not exist yet';

interface InspectionEntry {
  readonly createInspection: (config: InspectionConfig) => Inspection | null;
  readonly createPreviewHub: () => PreviewHub;
  readonly createChangeHub: () => ChangeHub;
}

function provides<T extends object>(
  entry: object,
  names: readonly (keyof T & string)[],
): entry is T {
  return names.every(
    (name) => name in entry && typeof Reflect.get(entry, name) === 'function',
  );
}

/** Loads the package's root entry; fails each test that needs it until construction provides it. */
export async function loadStoryPlay(): Promise<RootEntry> {
  const entry: object = await import('../../src/index.js');
  if (!provides<RootEntry>(entry, ['createStoryPlay'])) {
    throw new Error(NOT_BUILT);
  }
  return entry;
}

/** Loads the `./inspection` entry. */
export async function loadInspection(): Promise<InspectionEntry> {
  const entry: object = await import('../../src/inspection/index.js');
  if (
    !provides<InspectionEntry>(entry, [
      'createInspection',
      'createPreviewHub',
      'createChangeHub',
    ])
  ) {
    throw new Error(NOT_BUILT);
  }
  return entry;
}

/** Loads the proposal rules from the `./schemas` entry. */
export async function loadProposalRules(): Promise<ProposalEntry> {
  const entry: object = await import('../../src/schemas/index.js');
  if (!provides<ProposalEntry>(entry, ['checkProposal', 'activityOf'])) {
    throw new Error(NOT_BUILT);
  }
  return entry;
}

export function isRefusal<T>(value: Result<T>): value is Refusal {
  return typeof value === 'object' && value !== null && 'refused' in value;
}
