import type { Db } from '@offscreen/db';
import type { ImageGenerator } from '@offscreen/images';
import type { CostSupplier } from '@offscreen/model-execution';
import type { ObjectStorage } from '@offscreen/object-storage';
import type { Logger } from '@offscreen/observability';
import type { UsageServices } from '@offscreen/usage/composition';
import type { WriterRoutes } from './schemas/writer-routes.schema.js';
import type { Starters } from './story/starter.types.js';
import type { AccountClosures } from './story/account-closures.types.js';
import type { StoryHost } from './story/story-host.types.js';
import type { ExecutionPolicy, Mode } from './story/story-play.types.js';

/** What both apps give Story Play: the database, the routes and what each app's host does. */
export interface StoryPlayEnvironment extends StoryHost {
  readonly db: Db;
  /** SP-465: the account of a participant that is closed plays no more. */
  readonly closures: AccountClosures;
  readonly deployment: 'development' | 'release';
  /** The logger of the process, which Model Execution writes to (SP-344). */
  readonly logger: Pick<Logger, 'warn' | 'error'>;
  /** The writer routes; admission declares the Usage route derived from the mode's route (SP-202). */
  readonly routes: WriterRoutes;
  /** SP-239: whether this process keeps built-in storytellers in memory. */
  readonly cacheBuiltinStorytellers: boolean;
  /** The developers (user ids) who may inspect, where the deployment is development. */
  readonly inspectors?: readonly string[];
  /** Where illustrations are offered: their storage and start. The generators are the composer's (SP-211). */
  readonly illustrations?: {
    readonly storage: ObjectStorage;
    startIllustration: NonNullable<StoryHost['startIllustration']>;
  };
  /** SP-316: whose records correct estimated costs; the Worker gives its routes' suppliers. */
  readonly suppliers?: readonly CostSupplier[] | undefined;
  /** SP-443: the API's; without them no start can name a starter. */
  readonly starters?: Starters | undefined;
  readonly clock?: () => Date;
}

/** The environment with what `composeStoryPlayConfig` decides from it. */
export interface StoryPlayConfig extends Omit<
  StoryPlayEnvironment,
  'illustrations' | 'clock' | 'startIllustration'
> {
  /** Where Usage is reached: the composer gives the real one, a unit test its fake (USG-72). */
  readonly usage: UsageServices;
  readonly policy: ExecutionPolicy;
  readonly modes: readonly Mode[];
  /** SP-211: absent where illustrations are not offered; a mode without a generator offers none. */
  readonly illustrations?:
    | (NonNullable<StoryPlayEnvironment['illustrations']> & {
        readonly generators: Readonly<Partial<Record<Mode, ImageGenerator>>>;
      })
    | undefined;
  readonly clock: () => Date;
}
