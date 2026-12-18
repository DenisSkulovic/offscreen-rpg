import { eq } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import { refuse, type Actor, type Result } from '../commands/shared.js';
import { storyAttempt, storyStep } from '../db/tables/progression.js';
import { discloser } from './disclose.js';
import type { PreviewHub } from './preview-hub.js';
import { readSteps, type InspectionStep } from './steps.js';

export interface InspectionConfig {
  readonly db: Db;
  readonly deployment: 'development' | 'release';
  /** The developers (user ids) who may inspect. */
  readonly allowlist: readonly string[];
  /** The host's audit of a disclosure decision; its failure withholds the disclosure. */
  audit(event: {
    readonly developer: string;
    readonly storyId: string;
    readonly granted: boolean;
  }): Promise<void>;
  /** Where attempts report previews. */
  readonly previews: PreviewHub;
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
  ): Promise<Result<AsyncIterable<string>>>;
}

const DENIED = refuse('not_found');

/**
 * Development inspection (SP-140 to SP-143). It only reads, and only in development. Every read
 * and every stream batch checks the allowlist, the story's opt-in and current read access, and
 * is audited before anything is returned; any denial or audit failure is the same `not_found`.
 */
export function createInspection(config: InspectionConfig): Inspection | null {
  if (config.deployment !== 'development') {
    return null;
  }
  const { db } = config;
  const disclose = discloser(config);

  async function storyOfAttempt(
    attemptId: string,
  ): Promise<string | undefined> {
    try {
      const [row] = await db
        .select({ storyId: storyStep.storyId })
        .from(storyAttempt)
        .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
        .where(eq(storyAttempt.id, attemptId));
      return row?.storyId;
    } catch {
      return undefined;
    }
  }

  return {
    async listSteps(developer, storyId) {
      if (!(await disclose(developer, storyId, 'steps'))) {
        return DENIED;
      }
      return await readSteps(db, storyId);
    },
    async preview(developer, attemptId, signal) {
      const storyId = await storyOfAttempt(attemptId);
      if (
        storyId === undefined ||
        !(await disclose(developer, storyId, `preview:${attemptId}`))
      ) {
        return DENIED;
      }
      const permit = () => disclose(developer, storyId, `preview:${attemptId}`);
      return config.previews.subscribe(attemptId, signal, permit);
    },
  };
}
