import { z } from 'zod';

export const OFFER_SHAPES = ['landscape', 'portrait', 'square'] as const;

/** IL-22 to IL-25: what one passage offers at most, and how long its words are. */
export const OFFER_BOUNDS = {
  pictures: 8,
  title: 120,
  description: 500,
  /** What Images fits a prompt to (PIX-27). */
  promptBytes: 2000,
} as const;

/** What every offered picture is read with; `canAsk` is there only for who may ask (SP-423). */
const offered = {
  number: z.int().min(1).max(OFFER_BOUNDS.pictures),
  /** The paragraph it stands behind, 0 before the text; absent: behind the text. */
  place: z.int().min(0).optional(),
  shape: z.enum(OFFER_SHAPES),
  title: z.string().optional(),
  description: z.string().optional(),
  canAsk: z.boolean().optional(),
};

/** The latest attempt, which a new request names; only for who may ask. */
const attempt = z.uuid().optional();

/** IL-33, IL-34, IL-39: an offered picture of a passage as it is read, without what is to be drawn. */
export const pictureSchema = z.discriminatedUnion('state', [
  z.strictObject({ ...offered, state: z.literal('offered') }),
  z.strictObject({
    ...offered,
    state: z.literal('pending'),
    attempt,
    /** How long ago it was asked for, by the clock of the server. */
    askedMsAgo: z.int().min(0),
  }),
  z.strictObject({ ...offered, state: z.enum(['shown', 'failed']), attempt }),
]);
export type Picture = z.infer<typeof pictureSchema>;
