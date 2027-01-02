import type { PublishedChanges } from '@offscreen/library';
import type {
  storyAttempt,
  storyStep,
} from '../../db/tables/progression.table.js';
import type { agentToolCall } from '@offscreen/agents/db';
import type { storyWorkspaceRevision } from '../../db/tables/record.table.js';
import type { InspectionSteps } from '../../schemas/reads.schema.js';

/** A story's records and each attempt's expense, which is its operation's settled total (USG-35). */
export interface Records {
  readonly steps: readonly (typeof storyStep.$inferSelect)[];
  readonly attempts: readonly (typeof storyAttempt.$inferSelect)[];
  readonly calls: readonly {
    readonly attemptId: string;
    readonly inputTextId: string;
    readonly resultTextId: string | null;
    /** The call's stored `inputs`, as read; null where nothing was recorded (MEX-225). */
    readonly inputs: unknown;
  }[];
  readonly tools: readonly (typeof agentToolCall.$inferSelect)[];
  readonly revisions: readonly (typeof storyWorkspaceRevision.$inferSelect)[];
  readonly passages: readonly {
    readonly number: number;
    readonly edition: number | null;
  }[];
  readonly setups: readonly {
    readonly number: number;
    readonly edition: number;
  }[];
  readonly mode: string;
  /** SP-448: what each prepared step published, by the step's id. */
  readonly prepared: ReadonlyMap<
    string,
    NonNullable<InspectionSteps[number]['prepared']>
  >;
  readonly expenses: ReadonlyMap<string, bigint | string | number>;
}

export type { PublishedChanges };

export type PublishedChange = PublishedChanges['items'][number];

/** Whether a section of an attempt was recorded; an attempt that has not run has nothing yet. */
export type Coverage = 'recorded' | 'not applicable';

export type InspectionStep = InspectionSteps[number];

/** What the development event stream carries (SP-148); the first event confirms the inspected story. */
export type InspectionEvent =
  | {
      readonly type: 'ready';
      readonly storyId: string;
      readonly developerId: string;
    }
  | { readonly type: 'changed' }
  | { readonly type: 'quiet' };

/** Output pieces `from` to `to` (inclusive, counted within model step `step` from 1) joined as `text` (SP-149). */
export interface PreviewBatch {
  readonly step: number;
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
    listener: (
      message: string | undefined,
      channel: string | undefined,
    ) => void,
  ): Promise<() => Promise<void>>;
}
