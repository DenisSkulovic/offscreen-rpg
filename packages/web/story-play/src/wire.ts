import { z } from 'zod';

/* The browser's parse of what Story Play's response schemas do not own: the acknowledgement and the change notice. */

/** A command's success body is only an acknowledgement; the story is read again. */
export const acknowledgementSchema = z.looseObject({});

/** A change notice names the story and nothing else (SP-100). */
export const changeNoticeSchema = z.looseObject({ storyId: z.string() });
