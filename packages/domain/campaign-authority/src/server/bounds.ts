import { BYTE_LIMITS } from '../persistence/columns.js';
import { fail } from './errors.js';

// Deterministic logical row caps (PHYSICAL §3, FIXTURE §3, CUSTODY §4.4). Pure and synchronous. Call checkRow
// before every write and after every read. Logical size: 4-byte length prefix per column (null counts the
// prefix only) plus UTF-8 octets of the canonical text form counted exactly once (text/digest/UUID as-is,
// integers decimal, booleans true/false, timestamps ISO-8601 millisecond text). No second JSON escaping.

export type ColumnValue = string | number | boolean | Date | null;
export type Row = Readonly<Record<string, ColumnValue>>;
export type CappedTable =
  | 'narrative_operation'
  | 'narrative_campaign'
  | 'narrative_scene'
  | 'fx_opening'
  | 'fx_event';

const KIB = 1024;
export const COLUMN_PREFIX_BYTES = 4;
export const ISO_MS_BYTES = 24;
export const EVENT_MAX_ORDINAL = 16;

/** Whole logical-row caps stated by the specs. narrative_campaign has none stated (gap): see checkRow. */
export const ROW_CAP_BYTES = {
  narrative_operation: 1024 * KIB,
  narrative_scene: 128 * KIB,
  fx_opening: 512 * KIB,
  fx_event: 4 * KIB,
} as const;

/** Fixed declared column order (schema.ts keys). Missing key = refused-shape; unknown key = refused-shape. */
export const DECLARED_COLUMNS = {
  narrative_operation: [
    'id', 'ownerId', 'clientKey', 'kind', 'reservedCampaignId', 'campaignId', 'missionId', 'reservedSceneId',
    'baseSequence', 'baseSceneId', 'baseOfferId', 'selectedChoiceId', 'requestCanonical', 'requestSha',
    'setupCanonical', 'setupSha', 'captureCanonical', 'captureSha', 'permissionEpoch', 'phase', 'obstruction',
    'reason', 'version', 'lastMarkCanonical', 'lastMarkSha', 'resultCanonical', 'resultSha', 'publishedSceneId',
    'publishedSequence', 'createdAt', 'updatedAt',
  ],
  narrative_campaign: [
    'id', 'ownerId', 'openingOperationId', 'profile', 'headSceneId', 'headSequence', 'activeOperationId',
    'viewVersion', 'createdAt',
  ],
  narrative_scene: [
    'id', 'campaignId', 'sequence', 'operationId', 'parentSceneId', 'postViewCanonical', 'postViewSha',
    'passageCanonical', 'passageSha', 'adoptionCanonical', 'adoptionSha', 'offerId', 'offerCanonical', 'offerSha',
    'title', 'createdAt',
  ],
} as const;

/** Per-column octet maxima (min 1 for non-null text) from persistence BYTE_LIMITS. */
export const COLUMN_CAP_BYTES: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  narrative_operation: {
    ownerId: BYTE_LIMITS.ownerId,
    requestCanonical: BYTE_LIMITS.request,
    setupCanonical: BYTE_LIMITS.setup,
    captureCanonical: BYTE_LIMITS.capture,
    lastMarkCanonical: BYTE_LIMITS.mark,
    resultCanonical: BYTE_LIMITS.result,
  },
  narrative_campaign: { ownerId: BYTE_LIMITS.ownerId },
  narrative_scene: {
    postViewCanonical: BYTE_LIMITS.postView,
    passageCanonical: BYTE_LIMITS.passage,
    adoptionCanonical: BYTE_LIMITS.adoption,
    offerCanonical: BYTE_LIMITS.offer,
    title: BYTE_LIMITS.title,
  },
};

function utf8Octets(s: string): number {
  // Lone surrogates have no UTF-8 form; refuse rather than count replacement bytes.
  if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s)) return fail('unsafe-input');
  return Buffer.byteLength(s, 'utf8');
}

/** Canonical text octets of one non-null column value. */
export function valueOctets(v: Exclude<ColumnValue, null>): number {
  if (typeof v === 'string') return utf8Octets(v);
  if (typeof v === 'boolean') return v ? 4 : 5;
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v)) return fail('refused-shape');
    return String(v).length;
  }
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return fail('refused-shape');
    return ISO_MS_BYTES;
  }
  return fail('refused-shape');
}

/** (a) Per-column octet cap: non-null value must be 1..maxOctets for text; null passes. */
export function checkColumnOctets(value: ColumnValue, maxOctets: number): void {
  if (value === null) return;
  if (typeof value === 'string') {
    const n = utf8Octets(value);
    if (n < 1 || n > maxOctets) fail('over-cap');
    return;
  }
  if (valueOctets(value) > maxOctets) fail('over-cap');
}

/** (b) Deterministic logical size of columns in the given fixed order. */
export function logicalRowBytes(columns: readonly ColumnValue[]): number {
  let total = 0;
  for (const c of columns) total += COLUMN_PREFIX_BYTES + (c === null ? 0 : valueOctets(c));
  return total;
}

function orderedColumns(table: CappedTable, row: Row): { names: string[]; values: ColumnValue[] } {
  const declared = (DECLARED_COLUMNS as Record<string, readonly string[]>)[table];
  const names = declared ? [...declared] : Object.keys(row); // fx_*: column order not declared by spec (gap)
  if (declared) {
    const keys = Object.keys(row);
    if (keys.length !== names.length || keys.some((k) => !names.includes(k))) return fail('refused-shape');
  }
  const values = names.map((n) => {
    const v = row[n];
    return v === undefined ? fail('refused-shape') : v;
  });
  return { names, values };
}

function capFor(table: CappedTable, capBytes: number | undefined): number {
  const stated = (ROW_CAP_BYTES as Partial<Record<CappedTable, number>>)[table];
  const cap = stated ?? capBytes;
  if (cap === undefined || !Number.isSafeInteger(cap) || cap < 1) return fail('refused-shape');
  return cap;
}

/** (c) Per-column caps then whole-row cap. narrative_campaign has no stated cap: pass capBytes explicitly. */
export function checkRow(table: CappedTable, row: Row, capBytes?: number): number {
  const cap = capFor(table, capBytes);
  const { names, values } = orderedColumns(table, row);
  const colCaps = COLUMN_CAP_BYTES[table] ?? {};
  names.forEach((n, i) => {
    const max = colCaps[n];
    if (max !== undefined) checkColumnOctets(values[i] as ColumnValue, max);
  });
  const bytes = logicalRowBytes(values);
  if (bytes > cap) fail('over-cap');
  return bytes;
}

/**
 * A planned maximum later addition: the named column will hold up to maxOctets (non-null, so prefix + octets).
 * Applied to an existing column it replaces the current size with max(current, planned); a column absent
 * from the row adds a new one.
 */
export type Addition = { readonly column: string; readonly maxOctets: number };

export type ProspectivePlan = {
  /** Additions that all happen (e.g. both permit/retirement slots, event headroom). */
  readonly fixed: readonly Addition[];
  /** Mutually exclusive outcomes (refused-candidate vs result); only the largest must fit. */
  readonly alternatives: readonly (readonly Addition[])[];
};

function applyAdditions(sizes: Map<string, number>, adds: readonly Addition[]): void {
  for (const a of adds) {
    if (!Number.isSafeInteger(a.maxOctets) || a.maxOctets < 0) fail('refused-shape');
    const planned = COLUMN_PREFIX_BYTES + a.maxOctets;
    sizes.set(a.column, Math.max(sizes.get(a.column) ?? 0, planned));
  }
}

/** (d) Max over alternatives of the same deterministic calculation on actual row + fixed + alternative. */
export function prospectiveRowBytes(table: CappedTable, row: Row, plan: ProspectivePlan): number {
  const { names, values } = orderedColumns(table, row);
  const base = new Map<string, number>();
  names.forEach((n, i) => {
    const v = values[i] as ColumnValue;
    base.set(n, COLUMN_PREFIX_BYTES + (v === null ? 0 : valueOctets(v)));
  });
  applyAdditions(base, plan.fixed);
  const alts = plan.alternatives.length > 0 ? plan.alternatives : [[]];
  let max = 0;
  for (const alt of alts) {
    const sizes = new Map(base);
    applyAdditions(sizes, alt);
    let total = 0;
    for (const s of sizes.values()) total += s;
    if (total > max) max = total;
  }
  return max;
}

/** Refuses (over-cap) unless the actual row and the largest planned alternative both fit the whole-row cap. */
export function checkProspectiveRow(table: CappedTable, row: Row, plan: ProspectivePlan, capBytes?: number): number {
  const cap = capFor(table, capBytes);
  checkRow(table, row, capBytes);
  const bytes = prospectiveRowBytes(table, row, plan);
  if (bytes > cap) fail('over-cap');
  return bytes;
}

/** CUSTODY §4.4: permit <=4KiB, retirement <=4KiB, sha 64, status <=8 ('reserved'|'consumed'); per slot. */
export const RECOVERY_PERMIT_MAX_OCTETS = 4 * KIB;
export const RECOVERY_RETIREMENT_MAX_OCTETS = 4 * KIB;
const SHA_OCTETS = 64;
const STATUS_MAX_OCTETS = 8;

/** Maximal additions for both fixed recovery slots of a purpose; column names are caller's declared names. */
export function recoverySlotAdditions(
  columns: readonly {
    readonly permit: string;
    readonly permitSha: string;
    readonly status: string;
    readonly retirement: string;
    readonly retirementSha: string;
  }[],
): Addition[] {
  if (columns.length !== 2) return fail('refused-shape');
  return columns.flatMap((c) => [
    { column: c.permit, maxOctets: RECOVERY_PERMIT_MAX_OCTETS },
    { column: c.permitSha, maxOctets: SHA_OCTETS },
    { column: c.status, maxOctets: STATUS_MAX_OCTETS },
    { column: c.retirement, maxOctets: RECOVERY_RETIREMENT_MAX_OCTETS },
    { column: c.retirementSha, maxOctets: SHA_OCTETS },
  ]);
}

export type SlotStatus = 'reserved' | 'consumed' | 'retired';

/**
 * (e) Precheck remaining headroom before reservation/admission: needed event ordinals fit within 1..16 and a
 * further recovery slot exists when one is needed (generation2 only after generation1 retired; no generation3).
 */
export function precheckHeadroom(input: {
  readonly eventsUsed: number;
  readonly eventsNeeded: number;
  readonly slots: readonly [SlotStatus | null, SlotStatus | null];
  readonly needNewSlot: boolean;
}): void {
  const { eventsUsed, eventsNeeded, slots, needNewSlot } = input;
  if (![eventsUsed, eventsNeeded].every((n) => Number.isSafeInteger(n) && n >= 0)) fail('refused-shape');
  if (eventsUsed + eventsNeeded > EVENT_MAX_ORDINAL) fail('over-cap');
  if (slots[1] !== null && slots[0] === null) fail('corrupt-retained');
  if (!needNewSlot) return;
  const free = slots[0] === null || (slots[0] === 'retired' && slots[1] === null);
  if (!free) fail('over-cap');
}
