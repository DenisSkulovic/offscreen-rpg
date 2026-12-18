import { createHash } from 'node:crypto';
import {
  narrativeStartDigest,
  type StarterPin,
  type StarterRelease,
} from '@offscreen/content-packages';
import {
  passagePathFor,
  PublicationRefusal,
  type PreparedRelease,
} from './prepare.js';

export type PreparedVerification =
  | { readonly status: 'selection-stale' }
  | {
      readonly status: 'verified';
      readonly release: PreparedRelease;
      /** START.md, which the launch writes as the story's direction. */
      readonly start: string;
    };

const LONE_SURROGATE = /\p{Cs}/u;

/** The held text must still encode to exactly the bytes its release metadata names. */
function requireHeldBytes(
  text: string,
  held: { readonly bytes: number; readonly sha256: string },
): void {
  const encoded = Buffer.from(text, 'utf8');
  if (
    LONE_SURROGATE.test(text) ||
    encoded.byteLength !== held.bytes ||
    createHash('sha256').update(encoded).digest('hex') !== held.sha256
  ) {
    throw new PublicationRefusal('corrupt');
  }
}

/**
 * Resolves an exact listed pin and proves the held release is that release: every text is
 * re-hashed against its metadata and the canonical digest is recomputed. A pin that is not
 * listed is `selection-stale`; held content that does not match is an integrity failure and
 * throws. The result is built from a private copy of what was verified.
 */
export function verifyPreparedRelease(
  release: StarterRelease,
  pin: StarterPin,
): PreparedVerification {
  const found = release.resolveExperience(pin);
  if (found.status !== 'ok') {
    return { status: 'selection-stale' };
  }
  const held = structuredClone(found.value);

  requireHeldBytes(held.start.text, held.start);
  for (const document of held.documents) {
    requireHeldBytes(document.text, document);
  }
  requireHeldBytes(held.opening.passage, held.opening);

  const digest = narrativeStartDigest(held);
  if (
    digest !== held.digest ||
    digest !== pin.digest ||
    held.key !== pin.key ||
    held.version !== pin.version ||
    !Number.isSafeInteger(held.version) ||
    held.version < 1
  ) {
    throw new PublicationRefusal('corrupt');
  }

  return {
    status: 'verified',
    release: {
      key: held.key,
      version: String(held.version),
      digest,
      passage: { path: passagePathFor(1), text: held.opening.passage },
      documents: held.documents.map(({ path, title, text }) => ({
        path,
        title,
        text,
      })),
      offeredIntentions: held.opening.offeredIntentions.map(
        ({ label, text }) => ({ label, intent: text }),
      ),
    },
    start: held.start.text,
  };
}
