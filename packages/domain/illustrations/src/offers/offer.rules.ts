import { fitPrompt } from '@offscreen/images';
import { OFFER_SHAPES } from '../db/tables/illustration-offer.table.js';
import type { OfferedPicture, OfferShape } from './offer.types.js';

/** IL-24, IL-25: the bounds of what a passage offers. */
const OFFERS_MAX = 8;
const TITLE_MAX = 120;
const DESCRIPTION_MAX = 500;
const NO_WORDS = 'Picture';

/** IL-27: the pixels of each shape; each counts as one megapixel. */
export const SHAPE_SIZES = {
  landscape: { width: 1024, height: 768 },
  portrait: { width: 768, height: 1024 },
  square: { width: 992, height: 992 },
} as const satisfies Record<OfferShape, { width: number; height: number }>;

type Fields = Readonly<Record<string, unknown>>;

/** IL-22 to IL-25: anything that is given as a passage's pictures, read as its offers. */
export function readOffers(
  given: unknown,
  paragraphs: number,
): readonly OfferedPicture[] {
  if (!Array.isArray(given)) {
    return [];
  }
  return given
    .flatMap((picture: unknown) => readPicture(picture, paragraphs) ?? [])
    .slice(0, OFFERS_MAX)
    .map((offer, index) => ({ number: index + 1, ...offer }));
}

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null;

/** IL-23: none without a prompt, because there is nothing to draw. */
function readPicture(
  fields: unknown,
  paragraphs: number,
): Omit<OfferedPicture, 'number'> | undefined {
  if (!isFields(fields)) {
    return undefined;
  }
  const prompt = readPrompt(fields.prompt);
  if (prompt === undefined) {
    return undefined;
  }
  return {
    place: readPlace(fields.place, paragraphs),
    shape: readShape(fields.shape),
    title:
      readWords(fields.title, TITLE_MAX) ??
      readWords(fields.description, TITLE_MAX) ??
      NO_WORDS,
    description:
      readWords(fields.description, DESCRIPTION_MAX) ??
      readWords(fields.title, DESCRIPTION_MAX) ??
      NO_WORDS,
    prompt,
  };
}

function readPlace(value: unknown, paragraphs: number): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return paragraphs;
  }
  return Math.min(Math.max(Math.trunc(value), 0), paragraphs);
}

function readShape(value: unknown): OfferShape {
  return OFFER_SHAPES.find((shape) => shape === value) ?? 'landscape';
}

function readPrompt(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const fitted = fitPrompt(value.toWellFormed());
  return fitted.trim() === '' ? undefined : fitted;
}

/** IL-25: without NUL and broken pairs, cut to `max` characters; none when blank. */
function readWords(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const clean = value.replaceAll('\0', '').toWellFormed();
  // A character takes at most two code units.
  const cut = Array.from(clean.slice(0, max * 2))
    .slice(0, max)
    .join('');
  return cut.trim() === '' ? undefined : cut;
}
