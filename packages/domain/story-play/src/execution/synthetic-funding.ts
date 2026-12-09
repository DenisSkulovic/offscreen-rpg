import { z } from 'zod';
import { offscreenDeploymentSchema } from '../deployment.js';
import type { FundingPolicyProvider } from '../writing/usage.js';

/*
 * TEST-ONLY funding for scripted development runs, read identically by the API and the
 * Worker. It answers only the funding question, for accounts named in configuration; it
 * creates nothing. Payer, sponsorship rule, lane, caps, reservation and settlement are
 * checked by Story Play and Usage exactly as for any other provider.
 */

/** Usage requires funding to outlive the operation: the 24 h attempt deadline. */
const VALIDITY_MS = 48 * 60 * 60_000;

const schema = z
  .object({
    STORY_SYNTHETIC_FUNDING: z.enum(['enabled']).optional(),
    /** Comma-separated canonical (lowercase) Usage account ids, never user ids. */
    STORY_SYNTHETIC_FUNDING_ACCOUNTS: z
      .string()
      .transform((value) => value.split(',').map((id) => id.trim()))
      .pipe(z.array(z.uuid().lowercase()).max(32))
      .optional(),
    OFFSCREEN_DEPLOYMENT: offscreenDeploymentSchema,
    MODELS_TRANSPORT: z.string().optional(),
  })
  .superRefine((env, context) => {
    const refuse = (name: string) => {
      context.addIssue({ code: 'custom', path: [name] });
    };
    if (env.STORY_SYNTHETIC_FUNDING === undefined) {
      if (env.STORY_SYNTHETIC_FUNDING_ACCOUNTS !== undefined) {
        refuse('STORY_SYNTHETIC_FUNDING');
      }
      return;
    }
    if (env.STORY_SYNTHETIC_FUNDING_ACCOUNTS === undefined) {
      refuse('STORY_SYNTHETIC_FUNDING_ACCOUNTS');
    }
    if (env.OFFSCREEN_DEPLOYMENT !== 'development-poc') {
      refuse('OFFSCREEN_DEPLOYMENT');
    }
    if (env.MODELS_TRANSPORT !== 'scripted') {
      refuse('MODELS_TRANSPORT');
    }
  });

/**
 * `undefined` unless explicitly enabled. Any incompatible setting throws, naming the
 * variables only, so that the process does not start.
 */
export function readSyntheticFunding(
  env: Record<string, string | undefined>,
): FundingPolicyProvider | undefined {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const names = new Set(parsed.error.issues.map((issue) => issue.path[0]));
    throw new Error(`Invalid synthetic funding: ${[...names].join(', ')}`);
  }
  const { STORY_SYNTHETIC_FUNDING, STORY_SYNTHETIC_FUNDING_ACCOUNTS } =
    parsed.data;
  if (STORY_SYNTHETIC_FUNDING === undefined) {
    return undefined;
  }
  const accounts = new Set(STORY_SYNTHETIC_FUNDING_ACCOUNTS);
  return async (_tx, { accountId }) =>
    accounts.has(accountId)
      ? {
          fundingMode: 'sponsored',
          validUntil: new Date(Date.now() + VALIDITY_MS).toISOString(),
        }
      : undefined;
}
