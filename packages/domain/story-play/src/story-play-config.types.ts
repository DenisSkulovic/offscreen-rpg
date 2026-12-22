import type { Db } from '@offscreen/db';
import type { ImageGenerator } from '@offscreen/images';
import type { CostSupplier } from '@offscreen/model-execution';
import type { ObjectStorage } from '@offscreen/object-storage';
import type { UsageOperations } from '@offscreen/usage/composition';
import type { AttemptEndReport } from './attempt-end.types.js';
import type { ChangeHub } from './inspection/change-hub.js';
import type { WriterRoutes } from './schemas/writer-routes.js';
import type { ExecutionPolicy, Mode } from './story-play.types.js';

type AttemptEndSink = (report: AttemptEndReport) => void | Promise<void>;

export interface StoryPlayConfig {
  readonly db: Db;
  /** Where Usage is reached: the real one unless a unit test gives its fake (USG-72). */
  readonly usage?: UsageOperations | undefined;
  readonly policy: ExecutionPolicy;
  /** The writer routes; admission declares the Usage route derived from the mode's route (SP-202). */
  readonly routes: WriterRoutes;
  readonly modes: readonly Mode[];
  readonly deployment: 'development' | 'release';
  startAttempt(attemptId: string): Promise<void>;
  notify(storyId: string): void | Promise<void>;
  /** Told of each end an attempt reaches, best effort; wired by the Worker (SP-224). */
  readonly attemptEnded?: AttemptEndSink;
  /** Development only: told of every notice, as the subscribers are (SP-148). */
  readonly changes?: ChangeHub;
  /** SP-211: absent where illustrations are not offered; a mode without a generator offers none. */
  readonly illustrations?: {
    readonly generators: Readonly<Partial<Record<Mode, ImageGenerator>>>;
    readonly storage: ObjectStorage;
    startIllustration(job: IllustrationJob): Promise<void>;
  };
  /** SP-221: whose records correct estimated costs; the Worker gives its routes' suppliers. */
  readonly suppliers?: readonly CostSupplier[] | undefined;
  readonly clock: () => Date;
}

/** What starts an illustration's Workflow: the record and the image job that makes it. */
export interface IllustrationJob {
  readonly illustrationId: string;
  readonly jobId: string;
}
