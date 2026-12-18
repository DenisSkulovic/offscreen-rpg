import { randomUUID } from 'node:crypto';
import { mayRead, storySetting } from '../commands/story.js';
import type { Actor } from '../commands/shared.js';
import { storyInspectionAudit } from '../db/tables/records.js';
import type { InspectionConfig } from './inspection.js';

/**
 * Decides whether the developer may see the story now, audits the decision (the host's audit,
 * then Story Play's record) and answers whether the disclosure may proceed. A failure anywhere
 * is a refusal.
 */
export function discloser(config: InspectionConfig) {
  const { db } = config;
  return async (
    developer: Actor,
    storyId: string,
    subject: string,
  ): Promise<boolean> => {
    try {
      const granted =
        config.allowlist.includes(developer.userId) &&
        (await db.transaction(async (tx) => {
          const setting = await storySetting(tx, storyId);
          return (
            setting?.inspect === true && (await mayRead(tx, developer, storyId))
          );
        }));
      await config.audit({ developer: developer.userId, storyId, granted });
      await db.insert(storyInspectionAudit).values({
        id: randomUUID(),
        developerId: developer.userId,
        storyId,
        subject,
        granted,
      });
      return granted;
    } catch {
      return false;
    }
  };
}
