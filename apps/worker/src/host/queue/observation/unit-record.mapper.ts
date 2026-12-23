import type { UnitIdentity, UnitRecord } from './unit.types.js';

/** A unit's start or end as one log record. */
export function toUnitLogRecord(
  { event, ...fields }: UnitRecord,
  identity: UnitIdentity,
) {
  return {
    level: event === 'failed' ? ('error' as const) : ('info' as const),
    message: `activity ${event}`,
    // The `activity` field is the unit kind; the source adds the rest of its identity.
    fields: {
      ...fields,
      role: identity.role,
      system: identity.system,
      source: identity.source,
      unitId: identity.unitId,
      attempt: identity.attempt,
    },
  };
}
