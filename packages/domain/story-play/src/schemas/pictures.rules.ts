import { OFFER_BOUNDS, OFFER_SHAPES } from '@offscreen/illustrations/schemas';
import { z } from 'zod';

/** SP-415, SP-416: told only where a picture can be drawn; every word is paid for on each call. */
const PICTURES = {
  list: 'Optional: pictures this passage offers, each drawn only if somebody asks for it. Most passages need no picture or one.',
  place:
    'The paragraph the picture stands behind, counted from 1; 0 is before the text. Left out: after the text. Paragraphs are separated by blank lines.',
  shape: 'Left out: landscape.',
  title: 'A short name of the picture.',
  description: 'What is to be seen, for somebody who does not see the picture.',
  prompt: `What is to be drawn, in one to three sentences, at most ${OFFER_BOUNDS.promptBytes.toLocaleString('en-US')} bytes: what can be seen at one moment: who is there, how each looks, the place and the light. No names and no lettering.`,
} as const;

const picturesForm = z
  .array(
    z.strictObject({
      place: z.number().describe(PICTURES.place).optional(),
      shape: z.enum(OFFER_SHAPES).describe(PICTURES.shape).optional(),
      title: z
        .string()
        .max(OFFER_BOUNDS.title)
        .describe(PICTURES.title)
        .optional(),
      description: z
        .string()
        .max(OFFER_BOUNDS.description)
        .describe(PICTURES.description)
        .optional(),
      prompt: z.string().describe(PICTURES.prompt),
    }),
  )
  .max(OFFER_BOUNDS.pictures);
const { $schema: _pictures, ...toldPictures } = z.toJSONSchema(picturesForm);

/**
 * SP-417: a submission that also takes `pictures`, whatever stands there. The model is not told of
 * the field, because here no picture can be drawn (SP-415).
 */
export const takingPictures = <Shape extends z.core.$ZodShape>(
  told: z.ZodObject<Shape, z.core.$strict>,
) =>
  told
    .extend({ pictures: z.unknown().optional() })
    .meta({ properties: z.toJSONSchema(told).properties });

/** SP-415: the same where a picture can be drawn: the model is told the form, and anything is taken. */
export const offeringPictures = <Shape extends z.core.$ZodShape>(
  told: z.ZodObject<Shape, z.core.$strict>,
) =>
  told.extend({
    pictures: z
      .unknown()
      .optional()
      .meta({ ...toldPictures, description: PICTURES.list }),
  });
