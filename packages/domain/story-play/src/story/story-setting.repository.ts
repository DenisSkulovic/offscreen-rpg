import { eq } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import { storySetting } from '../db/tables/progression.table.js';
import type { Mode } from './story-play.types.js';

/** The story's mode (SP-120) and whether it may be inspected (SP-140), written once by its start. */
export interface StorySetting {
  readonly mode: Mode;
  readonly inspect: boolean;
}

/** The one read of the setting a story's start recorded. */
export class StorySettingRepository {
  async findSetting(
    tx: Executor,
    storyId: string,
  ): Promise<StorySetting | undefined> {
    const [row] = await tx
      .select({ mode: storySetting.mode, inspect: storySetting.inspect })
      .from(storySetting)
      .where(eq(storySetting.storyId, storyId));
    return (
      row && {
        mode: row.mode === 'live' ? 'live' : 'scripted',
        inspect: row.inspect,
      }
    );
  }

  /** The mode of a story that was started; one without a setting is a defect. */
  async readMode(tx: Executor, storyId: string): Promise<Mode> {
    const setting = await this.findSetting(tx, storyId);
    if (setting === undefined) {
      throw new Error(`story ${storyId} has no setting`);
    }
    return setting.mode;
  }
}
