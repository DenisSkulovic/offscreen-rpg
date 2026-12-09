import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '@offscreen/db';
import type { WriterPurpose } from '../writing/policy.js';
import type { WriterAdmissionPolicy } from '../writing/route-policy.js';
import { canonicalIntentJson, sha256Hex, type JsonValue } from './intent.js';
import {
  quotePayloadSchema,
  verifyQuote,
  type QuoteKeyRing,
  type QuotePayload,
} from './quote-token.js';
import { refuse } from './refusals.js';

/** What the player agrees to by sending a quote. */
export type QuotedConsent = Pick<
  QuotePayload,
  'phaseCaps' | 'priceDigest' | 'route'
>;

/**
 * The terms a quote of these phases states now; quoting and admission both read them here.
 * Price and route are one per policy; every purpose carries the same values.
 */
export function currentTerms(
  policy: WriterAdmissionPolicy,
  phases: readonly WriterPurpose[],
): QuotedConsent {
  const { priceDigest, routeId, routeVersion } = policy.opening;
  return {
    phaseCaps: Object.fromEntries(
      phases.map((phase) => [phase, policy[phase].capMicrousd]),
    ),
    priceDigest,
    route: { routeId, routeVersion },
  };
}

/** A prepared launch has no provider expense. */
export const FREE_LAUNCH_TERMS: QuotedConsent = {
  phaseCaps: { initialization: '0', opening: '0' },
  priceDigest: null,
  route: null,
};

const consentSchema = z.strictObject({
  phaseCaps: quotePayloadSchema.shape.phaseCaps,
  priceDigest: quotePayloadSchema.shape.priceDigest,
  route: quotePayloadSchema.shape.route,
});

/**
 * The quote's part of a command intent: the digest of the exact token and the terms it
 * states. Not a verification, so that a replay compares after expiry or key rotation;
 * `requireLiveQuote` verifies before anything is admitted.
 */
export function readUnverifiedQuoteTerms(
  token: string,
): { quoteTokenDigest: string; consent: QuotedConsent } | undefined {
  let value: unknown;
  try {
    value = JSON.parse(
      Buffer.from(token.split('.')[0] ?? '', 'base64url').toString('latin1'),
    );
  } catch {
    return undefined;
  }
  const parsed = quotePayloadSchema.safeParse(value);
  if (!parsed.success) {
    return undefined;
  }
  const { phaseCaps, priceDigest, route } = parsed.data;
  return {
    quoteTokenDigest: sha256Hex(token),
    consent: { phaseCaps, priceDigest, route },
  };
}

/** The consent stored in a command receipt intent. */
export function readConsent(intent: string): QuotedConsent {
  const { consent } = JSON.parse(intent) as { consent?: unknown };
  return consentSchema.parse(consent);
}

/**
 * Step 4, called under the command-key lock: the token is this actor's, command's and
 * selection's, states the current terms, and has not expired on the primary clock.
 */
export async function requireLiveQuote(
  tx: Tx,
  keys: QuoteKeyRing,
  token: string,
  expected: Pick<
    QuotePayload,
    'actorId' | 'commandKey' | 'purpose' | 'selectionDigest'
  > & { readonly terms: QuotedConsent },
): Promise<void> {
  const verified = verifyQuote(keys, token, expected);
  if (!verified.ok) {
    return refuse('quote_invalid');
  }
  const {
    selectionDigest: digest,
    phaseCaps,
    priceDigest,
    route,
  } = verified.payload;
  if (
    digest !== expected.selectionDigest ||
    canonicalIntentJson({ phaseCaps, priceDigest, route } as JsonValue) !==
      canonicalIntentJson(expected.terms as JsonValue)
  ) {
    return refuse('quote_invalid');
  }
  const { rows } = await tx.execute<{ live: boolean }>(
    sql`select clock_timestamp() < ${verified.payload.expiresAt}::timestamptz as "live"`,
  );
  if (rows[0]?.live !== true) {
    refuse('quote_expired');
  }
}
