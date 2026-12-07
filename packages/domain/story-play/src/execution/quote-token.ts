import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { COMMAND_KINDS } from '../db/tables.js';
import { canonicalIntentJson } from '../admission/intent.js';

/*
 * The signed command quote (shared contracts section 2.3):
 *   base64url(canonical JSON payload) . kid . base64url(HMAC-SHA-256)
 * It binds one actor, command key and command kind. It is not a clearance: expiry is
 * compared with the primary database clock, and the selection digest, caps, price and
 * route are compared with current facts, by the admitting composer.
 *
 * A prepared launch has no provider expense: it is signed with zero caps and a null price
 * digest and route. Every other quote has positive caps, a price digest and a route.
 */

const MAC_CONTEXT = 'offscreen.story-play.quote.v1\n';
const MAX_TOKEN_CHARS = 4096;
const MIN_KEY_BYTES = 32;
const MAX_MICROUSD = 9_223_372_036_854_775_807n;

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const kid = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);
const identifier = z.string().min(1).max(256);
const microusd = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,18})$/)
  .refine((value) => BigInt(value) <= MAX_MICROUSD);

export const quotePayloadSchema = z
  .strictObject({
    v: z.literal(1),
    actorId: identifier,
    commandKey: z.string().min(1).max(128),
    purpose: z.enum(COMMAND_KINDS),
    selectionDigest: digest,
    phaseCaps: z.strictObject({
      initialization: microusd.optional(),
      opening: microusd.optional(),
      continuation: microusd.optional(),
    }),
    priceDigest: digest.nullable(),
    route: z
      .strictObject({ routeId: identifier, routeVersion: identifier })
      .nullable(),
    expiresAt: z.iso.datetime(),
  })
  .refine(
    ({ purpose, phaseCaps, priceDigest, route }) => {
      const caps = Object.values(phaseCaps);
      return priceDigest === null || route === null
        ? purpose === 'launch' &&
            priceDigest === route &&
            caps.every((cap) => cap === '0')
        : caps.every((cap) => cap !== '0');
    },
    { message: 'a free quote is a zero-cost launch without price or route' },
  )
  .refine(
    ({ purpose, phaseCaps }) => {
      const phases = Object.keys(phaseCaps).sort().join(' ');
      switch (purpose) {
        case 'launch':
          return phases === 'initialization opening';
        case 'decision':
          return phases === 'continuation';
        case 'opening-start':
          return phases === 'opening';
        case 'retry':
          return /^(initialization|opening|continuation)$/.test(phases);
      }
    },
    { message: 'phaseCaps do not match the purpose', path: ['phaseCaps'] },
  );
export type QuotePayload = z.infer<typeof quotePayloadSchema>;

export interface QuoteKey {
  readonly kid: string;
  /** At least 32 bytes. */
  readonly key: Buffer;
}

/** A previous key verifies until the composition root removes it from the ring. */
export interface QuoteKeyRing {
  readonly current: QuoteKey;
  readonly previous: readonly (QuoteKey & { readonly retiredAt: string })[];
}

export type QuoteVerification =
  | { readonly ok: true; readonly payload: QuotePayload }
  /** No reason is given for any refusal. */
  | { readonly ok: false };

const REFUSED: QuoteVerification = { ok: false };

/** A ring that cannot be used is a configuration fault and throws. */
function keysOf(ring: QuoteKeyRing): readonly QuoteKey[] {
  const keys = [ring.current, ...ring.previous];
  if (
    keys.some(
      (k) => !kid.safeParse(k.kid).success || k.key.length < MIN_KEY_BYTES,
    ) ||
    new Set(keys.map((k) => k.kid)).size !== keys.length
  )
    throw new Error('invalid quote key ring');
  return keys;
}

const macOf = (key: Buffer, signed: string): Buffer =>
  createHmac('sha256', key).update(`${MAC_CONTEXT}${signed}`).digest();

/** Only the canonical unpadded form of some bytes decodes. */
function decodeBase64url(text: string): Buffer | undefined {
  const bytes = Buffer.from(text, 'base64url');
  return bytes.toString('base64url') === text ? bytes : undefined;
}

export function signQuote(ring: QuoteKeyRing, payload: QuotePayload): string {
  keysOf(ring);
  const body = Buffer.from(
    canonicalIntentJson(quotePayloadSchema.parse(payload)),
    'ascii',
  ).toString('base64url');
  const signed = `${body}.${ring.current.kid}`;
  const token = `${signed}.${macOf(ring.current.key, signed).toString('base64url')}`;
  if (token.length > MAX_TOKEN_CHARS) throw new Error('quote token too large');
  return token;
}

export function verifyQuote(
  ring: QuoteKeyRing,
  token: string,
  expected: Pick<QuotePayload, 'actorId' | 'commandKey' | 'purpose'>,
): QuoteVerification {
  const keys = keysOf(ring);
  if (token.length > MAX_TOKEN_CHARS) return REFUSED;
  const parts = token.split('.');
  if (parts.length !== 3) return REFUSED;
  const [body, keyId, mac] = parts as [string, string, string];
  const entry = keys.find((k) => k.kid === keyId);
  const given = decodeBase64url(mac);
  const bytes = decodeBase64url(body);
  if (!entry || !given || !bytes) return REFUSED;
  const computed = macOf(entry.key, `${body}.${keyId}`);
  if (given.length !== computed.length || !timingSafeEqual(given, computed))
    return REFUSED;

  const text = bytes.toString('latin1');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return REFUSED;
  }
  const parsed = quotePayloadSchema.safeParse(value);
  if (!parsed.success || canonicalIntentJson(parsed.data) !== text)
    return REFUSED;
  const payload = parsed.data;
  return payload.actorId === expected.actorId &&
    payload.commandKey === expected.commandKey &&
    payload.purpose === expected.purpose
    ? { ok: true, payload }
    : REFUSED;
}
