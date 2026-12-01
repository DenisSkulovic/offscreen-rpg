import { z } from 'zod';
import {
  canonicalStoryLaunchRequestJson,
  type StoryLaunchRequest,
} from '@offscreen/story-interface/story-launch';
import { assertCurrentOwner, type OwnerCapture } from '@/src/shared/api/web-owner';

const TTL_MS = 24 * 60 * 60 * 1000;
const storagePrefix = 'offscreen:story-launch-pointer:v1';

export const launchPointerSchema = z.strictObject({
  version: z.literal(1),
  viewerId: z.string().min(1),
  operationId: z.uuid(),
  requestHash: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  createdAt: z.number().int().positive(),
});

export type LaunchPointer = z.infer<typeof launchPointerSchema>;

function storageKey(viewerId: string) {
  return `${storagePrefix}:${viewerId}`;
}

export type LaunchSlot =
  | { kind: 'absent' }
  | { kind: 'present'; pointer: LaunchPointer }
  | { kind: 'expired'; raw: string }
  | { kind: 'invalid'; raw: string }
  | { kind: 'unavailable' };

type RawRead = { ok: true; raw: string | null } | { ok: false };

function readStored(viewerId: string): RawRead {
  try {
    if (typeof sessionStorage === 'undefined') {
      return { ok: false };
    }
    return { ok: true, raw: sessionStorage.getItem(storageKey(viewerId)) };
  } catch {
    return { ok: false };
  }
}

function classify(raw: string, viewerId: string): LaunchSlot {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { kind: 'invalid', raw };
  }
  const parsed = launchPointerSchema.safeParse(json);
  if (!parsed.success || parsed.data.viewerId !== viewerId) {
    return { kind: 'invalid', raw };
  }
  if (Date.now() - parsed.data.createdAt > TTL_MS) {
    return { kind: 'expired', raw };
  }
  return { kind: 'present', pointer: parsed.data };
}

/** Read-only discriminated view of the slot; never mutates storage. */
export function readLaunchSlot(capture: OwnerCapture, viewerId: string): LaunchSlot {
  assertCurrentOwner(capture);
  const read = readStored(viewerId);
  if (!read.ok) {
    return { kind: 'unavailable' };
  }
  if (read.raw === null) {
    return { kind: 'absent' };
  }
  return classify(read.raw, viewerId);
}

/**
 * Remove the key only while it still holds exactly `raw`, then require
 * absence on re-read. A replacement written meanwhile is never erased.
 */
function compareRemoveRaw(viewerId: string, raw: string): boolean {
  try {
    const before = readStored(viewerId);
    if (!before.ok || before.raw !== raw) {
      return false;
    }
    sessionStorage.removeItem(storageKey(viewerId));
    const after = readStored(viewerId);
    return after.ok && after.raw === null;
  } catch {
    return false;
  }
}

/**
 * Synchronous conditional reservation: only verified absence (an expired or
 * invalid entry is compare-removed and re-read absent first). Succeeds only
 * when the exact serialized bytes read back. No cross-tab atomicity claim.
 */
export function reserveLaunchPointer(
  capture: OwnerCapture,
  viewerId: string,
  pointer: LaunchPointer,
): boolean {
  assertCurrentOwner(capture);
  const mine = launchPointerSchema.safeParse(pointer);
  if (
    !mine.success ||
    mine.data.viewerId !== viewerId ||
    Date.now() - mine.data.createdAt > TTL_MS
  ) {
    return false;
  }
  const slot = readLaunchSlot(capture, viewerId);
  if (slot.kind === 'expired' || slot.kind === 'invalid') {
    if (!compareRemoveRaw(viewerId, slot.raw)) {
      return false;
    }
  } else if (slot.kind !== 'absent') {
    return false;
  }
  const recheck = readStored(viewerId);
  if (!recheck.ok || recheck.raw !== null) {
    return false;
  }
  const serialized = JSON.stringify(mine.data);
  try {
    sessionStorage.setItem(storageKey(viewerId), serialized);
  } catch {
    return false;
  }
  const back = readStored(viewerId);
  return back.ok && back.raw === serialized;
}

/**
 * Transitional wrapper: returns the valid pointer only. Expired/invalid
 * entries are compare-removed; a differing request digest never clears.
 * Callers compare status instead (04 migrates to readLaunchSlot).
 */
export async function loadLaunchPointer(
  capture: OwnerCapture,
  viewerId: string,
  _request?: StoryLaunchRequest,
): Promise<LaunchPointer | null> {
  const slot = readLaunchSlot(capture, viewerId);
  if (slot.kind === 'present') {
    return slot.pointer;
  }
  if (slot.kind === 'expired' || slot.kind === 'invalid') {
    compareRemoveRaw(viewerId, slot.raw);
  }
  return null;
}

/**
 * Transitional wrapper over reserveLaunchPointer: never overwrites an
 * occupied slot and throws when the pointer is not verified, so a caller
 * cannot proceed to dispatch on an unconfirmed pointer.
 */
export function saveLaunchPointer(capture: OwnerCapture, pointer: LaunchPointer) {
  if (!reserveLaunchPointer(capture, pointer.viewerId, pointer)) {
    throw new Error('launch pointer reservation failed');
  }
}

/**
 * Exact compare-remove: the stored raw value must decode to the caller's
 * pointer identity. Returns true only when removed and re-read absent.
 * Another pointer is never deleted.
 */
export function clearLaunchPointer(
  capture: OwnerCapture,
  pointer: LaunchPointer,
): boolean {
  assertCurrentOwner(capture);
  const mine = launchPointerSchema.safeParse(pointer);
  if (!mine.success) {
    return false;
  }
  const read = readStored(pointer.viewerId);
  if (!read.ok || read.raw === null) {
    return false;
  }
  const slot = classify(read.raw, pointer.viewerId);
  if (
    slot.kind !== 'present' ||
    JSON.stringify(slot.pointer) !== JSON.stringify(mine.data)
  ) {
    return false;
  }
  return compareRemoveRaw(pointer.viewerId, read.raw);
}

export function parseLaunchPointer(raw: unknown): LaunchPointer | null {
  const parsed = launchPointerSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export async function hashStoryLaunchRequest(
  request: StoryLaunchRequest,
): Promise<string> {
  const data = new TextEncoder().encode(canonicalStoryLaunchRequestJson(request));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
