import type {
  storyAttempt,
  storyStep,
} from '../../db/tables/progression.table.js';
import type {
  storyToolCall,
  storyWorkspaceRevision,
} from '../../db/tables/record.table.js';
import type { Microusd } from '../../schemas/shapes.schema.js';
import type { ContentState } from '../../story/stored-text.rules.js';
import type { DiffLine } from './line-diff.rules.js';

/** A story's records and each attempt's expense, which is its operation's settled total (USG-35). */
export interface Records {
  readonly steps: readonly (typeof storyStep.$inferSelect)[];
  readonly attempts: readonly (typeof storyAttempt.$inferSelect)[];
  readonly calls: readonly {
    readonly attemptId: string;
    readonly inputTextId: string;
    readonly resultTextId: string | null;
  }[];
  readonly tools: readonly (typeof storyToolCall.$inferSelect)[];
  readonly revisions: readonly (typeof storyWorkspaceRevision.$inferSelect)[];
  readonly passages: readonly {
    readonly number: number;
    readonly edition: number | null;
  }[];
  readonly mode: string;
  readonly expenses: ReadonlyMap<string, bigint | string | number>;
}

/** Whether a section of an attempt was recorded; an attempt that has not run has nothing yet. */
export type Coverage = 'recorded' | 'not applicable';

export interface InspectionStep {
  readonly stepId: string;
  /** `scripted` amounts are synthetic (SP-146). */
  readonly mode: string;
  /** The configuration the step captured when it was created (SP-146). */
  readonly configuration: {
    readonly revision: number;
    readonly profile: { readonly id: string; readonly revision: number } | null;
    readonly ownStorytellerPrompt: boolean;
  };
  /** The passage the step published, once it has. */
  readonly passage: number | null;
  readonly attempts: readonly {
    readonly attemptId: string;
    readonly state: string;
    /** Why a failed attempt failed (SP-144); null otherwise. */
    readonly failure: string | null;
    readonly coverage: {
      readonly calls: Coverage;
      readonly toolCalls: Coverage;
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
    /** What the attempt's proposal published, once it has. */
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
    /** Against the previous revision of the path; null when the text is too long to compare (SP-140). */
    readonly diff: readonly DiffLine[] | null;
  }[];
}

export interface PublishedChange {
  readonly documentId: string;
  readonly kind: 'added' | 'removed' | 'replaced';
  /** The path before and after the change; null on the side where the document does not exist. */
  readonly before: string | null;
  readonly after: string | null;
}

export interface PublishedChanges {
  readonly items: readonly PublishedChange[];
  readonly next?: string;
}

/** What the development event stream carries (SP-148); the first event confirms the inspected story. */
export type InspectionEvent =
  | {
      readonly type: 'ready';
      readonly storyId: string;
      readonly developerId: string;
    }
  | { readonly type: 'changed' };

/** Output pieces `from` to `to` (inclusive, counted per attempt from 1) joined as `text` (SP-149). */
export interface PreviewBatch {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

/** What the Worker needs of the preview user's client; `@offscreen/cache`'s `RedisClient` fits. */
export interface PreviewPublisher {
  publish(channel: string, message: string): Promise<unknown>;
}

/** What the API needs of the preview user's subscriber; `@offscreen/cache`'s `RedisSubscriber` fits. */
export interface PreviewSource {
  subscribePattern(
    pattern: string,
    listener: (message: string | null, channel: string | null) => void,
  ): Promise<() => Promise<void>>;
}
