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

function readRaw(viewerId: string): unknown {
  if (typeof sessionStorage === 'undefined') {
    return null;
  }
  try {
    const raw = sessionStorage.getItem(storageKey(viewerId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** Unconditional removal for this viewer's own expired/corrupt entry only. */
function removeLaunchKey(viewerId: string) {
  if (typeof sessionStorage === 'undefined') {
    return;
  }
  sessionStorage.removeItem(storageKey(viewerId));
}

export async function loadLaunchPointer(
  capture: OwnerCapture,
  viewerId: string,
  request?: StoryLaunchRequest,
): Promise<LaunchPointer | null> {
  assertCurrentOwner(capture);
  const raw = readRaw(viewerId);
  const parsed = launchPointerSchema.safeParse(raw);
  if (!parsed.success) {
    if (raw !== null) {
      removeLaunchKey(viewerId);
    }
    return null;
  }
  if (Date.now() - parsed.data.createdAt > TTL_MS) {
    removeLaunchKey(viewerId);
    return null;
  }
  if (parsed.data.viewerId !== viewerId) {
    removeLaunchKey(viewerId);
    return null;
  }
  if (request && parsed.data.requestHash !== undefined) {
    const digest = await hashStoryLaunchRequest(request);
    // The hash is async: a delayed digest must not touch storage for a stale owner.
    assertCurrentOwner(capture);
    if (parsed.data.requestHash !== digest) {
      clearLaunchPointer(capture, parsed.data);
      return null;
    }
  }
  return parsed.data;
}

export function saveLaunchPointer(capture: OwnerCapture, pointer: LaunchPointer) {
  assertCurrentOwner(capture);
  if (typeof sessionStorage === 'undefined') {
    return;
  }
  sessionStorage.setItem(storageKey(pointer.viewerId), JSON.stringify(pointer));
}

/**
 * Exact compare-remove: active capture and the stored pointer must serialize
 * identically to the caller's pointer (operationId/hash/createdAt). Another
 * incarnation's pointer is never deleted. Returns whether removed.
 */
export function clearLaunchPointer(
  capture: OwnerCapture,
  pointer: LaunchPointer,
): boolean {
  assertCurrentOwner(capture);
  if (typeof sessionStorage === 'undefined') {
    return false;
  }
  const key = storageKey(pointer.viewerId);
  const stored = launchPointerSchema.safeParse(readRaw(pointer.viewerId));
  const mine = launchPointerSchema.safeParse(pointer);
  if (
    !stored.success ||
    !mine.success ||
    JSON.stringify(stored.data) !== JSON.stringify(mine.data)
  ) {
    return false;
  }
  sessionStorage.removeItem(key);
  return true;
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
