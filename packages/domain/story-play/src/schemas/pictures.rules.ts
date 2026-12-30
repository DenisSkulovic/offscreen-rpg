import { z } from 'zod';

/**
 * SP-417: a submission that also takes `pictures`, whatever stands there. The model is not told of
 * the field before SP-415 is built, so what it is told stays as it was.
 */
export const takingPictures = <Shape extends z.core.$ZodShape>(
  told: z.ZodObject<Shape, z.core.$strict>,
) =>
  told
    .extend({ pictures: z.unknown().optional() })
    .meta({ properties: z.toJSONSchema(told).properties });
