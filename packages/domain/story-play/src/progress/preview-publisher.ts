import type { Db } from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';
import { z } from 'zod';
import type { InspectionConfig } from '../inspection/config.js';
import { requireInspector } from '../inspection/designation.js';

/** Development previews of one story. In production nothing is ever published to it. */
export const devChannel = (storyId: string): string => `story:${storyId}:dev`;

export const PREVIEW_BATCH_BYTES = 4096;
const DISCLOSURE_CACHE_MS = 2000;

export const previewMessageSchema = z.strictObject({
  attemptId: z.uuid(),
  stepId: z.string().min(1).max(200),
  seq: z.number().int().nonnegative(),
  text: z.string().min(1),
});
export type PreviewMessage = z.infer<typeof previewMessageSchema>;

export interface PreviewTarget {
  readonly storyId: string;
  readonly attemptId: string;
  readonly stepId: string;
}

export interface PreviewPublisher {
  /**
   * The `publish` of one step's preview handoff. It never rejects; `false` (denied, check failed or
   * broker failed) turns that handoff off.
   */
  forStep(target: PreviewTarget): (text: string) => Promise<boolean>;
}

/** Splits on code points so each piece is at most `PREVIEW_BATCH_BYTES` of UTF-8. */
function pieces(text: string): string[] {
  if (Buffer.byteLength(text) <= PREVIEW_BATCH_BYTES) return [text];
  const out: string[] = [];
  let piece = '';
  let bytes = 0;
  for (const char of text) {
    const size = Buffer.byteLength(char);
    if (bytes + size > PREVIEW_BATCH_BYTES) {
      out.push(piece);
      piece = '';
      bytes = 0;
    }
    piece += char;
    bytes += size;
  }
  out.push(piece);
  return out;
}

/**
 * Publish-time authorization (LWP §3): `canDisclose` is asked per piece from an answer at most 2 s
 * old, counted from when it was asked. An absent, failing or too slow check publishes nothing.
 */
export function createPreviewPublisher(
  redis: { publish(channel: string, message: string): Promise<unknown> },
  canDisclose: ((storyId: string) => Promise<boolean>) | undefined,
): PreviewPublisher {
  const answers = new Map<string, { at: number; allowed: Promise<boolean> }>();
  const fresh = (at: number): boolean => Date.now() - at < DISCLOSURE_CACHE_MS;
  const disclosable = async (storyId: string): Promise<boolean> => {
    let answer = answers.get(storyId);
    if (!answer || !fresh(answer.at)) {
      for (const [key, old] of answers) if (!fresh(old.at)) answers.delete(key);
      answer = {
        at: Date.now(),
        allowed: (async () => (await canDisclose?.(storyId)) === true)().catch(
          () => false,
        ),
      };
      answers.set(storyId, answer);
    }
    return (await answer.allowed) && fresh(answer.at);
  };
  return {
    forStep({ storyId, attemptId, stepId }) {
      let seq = 0;
      return async (text) => {
        try {
          for (const piece of text === '' ? [] : pieces(text)) {
            if (!(await disclosable(storyId))) return false;
            const message: PreviewMessage = {
              attemptId,
              stepId,
              seq: seq++,
              text: piece,
            };
            await redis.publish(devChannel(storyId), JSON.stringify(message));
          }
          return true;
        } catch {
          return false;
        }
      };
    },
  };
}

/**
 * The designation-aware `canDisclose`: some allowlisted inspector may currently read this story's
 * diagnostics. False outside `development-poc`, with no statement run.
 */
export function createPreviewDisclosure(
  db: Db,
  cfg: InspectionConfig,
): (storyId: string) => Promise<boolean> {
  return async (storyId) => {
    if (cfg.OFFSCREEN_DEPLOYMENT !== 'development-poc') return false;
    for (const userId of cfg.DEV_INSPECTORS ?? []) {
      try {
        await db.transaction((tx) =>
          requireInspector(tx, cfg, { userId }, storyId),
        );
        return true;
      } catch (error) {
        if (!(error instanceof AuthorityDenied)) throw error;
      }
    }
    return false;
  };
}

/**
 * What a Worker host installs: nothing unless the deployment is `development-poc` and it handed over
 * the preview transport, which it does only when that is explicitly enabled.
 */
export function installPreviewPublisher(
  db: Db,
  cfg: InspectionConfig,
  redis: Parameters<typeof createPreviewPublisher>[0] | undefined,
): PreviewPublisher | undefined {
  if (cfg.OFFSCREEN_DEPLOYMENT !== 'development-poc' || redis === undefined)
    return undefined;
  return createPreviewPublisher(redis, createPreviewDisclosure(db, cfg));
}
