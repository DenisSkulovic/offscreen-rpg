import { z } from 'zod';

import type { Change } from './feature.schema.js';
import type {
  ChangeRecord,
  Feature,
  FeatureRefusal,
  State,
} from './feature.types.js';
import { FEATURES } from './feature.types.js';

export function toRefusal<Code extends string>(
  code: Code,
): FeatureRefusal<Code> {
  return { kind: 'refused', code };
}

/** The last change decides; a feature never changed follows the catalog (ENT-2, ENT-23). */
export function isHeld(name: Feature, state: State | undefined): boolean {
  return state?.held ?? FEATURES[name].heldByDefault;
}

/** The version a change gives; a feature never changed starts at 1 (ENT-6). */
export function calculateVersion(change: Change): number {
  return (change.expectedVersion ?? 0) + 1;
}

/** Whether a recorded change is this one, repeated (ENT-7, ENT-27). */
export function isSameChange(record: ChangeRecord, change: Change): boolean {
  return (
    record.userId === change.userId &&
    record.feature === change.feature &&
    record.version === calculateVersion(change) &&
    record.held === change.held &&
    record.operatorId === change.operator &&
    record.reason === change.reason
  );
}

/** A text of 1 to `maxBytes` UTF-8 bytes (ENT-17). */
export function boundedText(maxBytes: number): z.ZodType<string, string> {
  return z.string().refine((value) => {
    const bytes = Buffer.byteLength(value, 'utf8');
    return bytes >= 1 && bytes <= maxBytes;
  });
}
