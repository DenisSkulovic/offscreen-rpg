import { z } from 'zod';
import { FEATURE_NAMES, type Feature } from './catalog.js';

/* Input bounds (ENT-17) and the refusal shape shared by every call. */

export const bytes = (max: number) =>
  z.string().refine((value) => {
    const length = Buffer.byteLength(value, 'utf8');
    return length >= 1 && length <= max;
  });
export const userId = bytes(256);
export const feature = z.enum(FEATURE_NAMES as [Feature, ...Feature[]]);
export const lookup = z.strictObject({ userId, feature });

export interface Denied<R extends string> {
  readonly status: 'denied';
  readonly reason: R;
}
export const denied = <R extends string>(reason: R): Denied<R> => ({
  status: 'denied',
  reason,
});
