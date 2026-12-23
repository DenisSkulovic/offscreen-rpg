import { z } from 'zod';
import { MODES } from '../db/tables/index.js';

/*
 * The plain input values every call shares, with their bounds (USG-46, USG-47). A call whose input
 * does not parse refuses with `invalid_input` and writes nothing.
 */

/** The longest page of accounts, scopes or due reads (USG-65, USG-71, USG-73). */
export const MAX_PAGE = 100;

export const text = (maxBytes = 256) =>
  z
    .string()
    .refine(
      (value) =>
        value.length > 0 &&
        !value.includes('\0') &&
        Buffer.byteLength(value, 'utf8') <= maxBytes,
      `1 to ${String(maxBytes)} UTF-8 bytes without NUL`,
    );
export const uuid = z.uuid();

export const mode = z.enum(MODES);
export type Mode = z.infer<typeof mode>;

/** Which operator changed a limit or a freeze, and why. */
export const operatorRecord = { operatorId: text(), reason: text(1024) };
