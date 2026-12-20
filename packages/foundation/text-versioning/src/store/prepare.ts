import { digestOf, encodeDelta, encodeFull, type Frame } from '../index.js';

/** A text encoded before the transaction, so no codec work runs under a lock. */
export interface PreparedText {
  readonly text: string;
  readonly digest: string;
  readonly byteLength: number;
  /** The earlier stored text this one is a delta against, with its delta frame. */
  readonly base?: {
    readonly id: string;
    readonly digest: string;
    readonly delta: Frame;
  };
  /** The full frame, prepared when there is no delta or it is not clearly small. */
  readonly full?: Frame;
}

/**
 * Encodes `text` with no database work, so callers can run it before their lock. With `base` (the stored text it was edited from, its
 * id and text) a delta is prepared; `putTexts` decides whether to keep it. Throws `RangeError`
 * for text that is not well-formed or is over the text limit.
 */
export async function prepareText(
  text: string,
  base?: { readonly id: string; readonly text: string },
): Promise<PreparedText> {
  const digest = digestOf(text);
  const byteLength = Buffer.byteLength(text, 'utf8');
  const baseDigest = base === undefined ? undefined : digestOf(base.text);
  if (base === undefined || baseDigest === undefined || baseDigest === digest) {
    return { text, digest, byteLength, full: await encodeFull(text) };
  }
  const delta = await encodeDelta(text, base.text);
  return {
    text,
    digest,
    byteLength,
    base: { id: base.id, digest: baseDigest, delta },
    // A delta under a quarter of the text needs no comparison with the full frame.
    ...(delta.payload.length * 4 >= byteLength
      ? { full: await encodeFull(text) }
      : {}),
  };
}
