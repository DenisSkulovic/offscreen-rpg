import { z } from 'zod';

/** The developer controls the API reports; anything but `true` is absent. */
export const devCapabilitiesSchema = z
  .object({ inspect: z.boolean().catch(false) })
  .catch({ inspect: false });

/** A command's success body is only an acknowledgement; the start is read again. */
export const acknowledgementSchema = z.looseObject({});
