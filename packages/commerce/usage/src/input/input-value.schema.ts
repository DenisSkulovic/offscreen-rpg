import { z } from 'zod';
import { MODES } from '../db/tables/index.js';
import { text } from './input-value.rules.js';

export type Mode = z.infer<typeof mode>;

/** The longest page of accounts, scopes or due reads (USG-65, USG-71, USG-73). */
export const MAX_PAGE = 100;

export const uuid = z.uuid();

export const mode = z.enum(MODES);

/** Which operator changed a limit or a freeze, and why (USG-263). */
export const operatorRecord = { operatorId: text(), reason: text(1024) };
