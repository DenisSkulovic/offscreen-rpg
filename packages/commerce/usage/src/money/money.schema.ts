import { z } from 'zod';
import { MAX_BIGINT } from './money.rules.js';

/** An amount an input carries, in micro-USD: from zero to the largest storable amount (USG-265). */
export const micro = z.bigint().min(0n).max(MAX_BIGINT);
