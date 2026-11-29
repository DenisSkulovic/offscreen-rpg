/**
 * Per-request guarded web v1 context (NEXT-E1-01 T02).
 *
 * Realizes INTERFACES.md section A `web-v1-context.ts`. Inert: nothing here is
 * registered or wired. Context is keyed only by the actual request headers
 * object (never by header names or a global), is attached solely by trusted
 * server code after an admitted match, and is never read from client input.
 */
import { HttpException } from '@nestjs/common';
import type { Request } from 'express';
import { webOwnerTagPurpose, webOwnerTagsEqual } from './web-owner-tag.js';
import type { WebV1Mode, WebV1Purpose } from './web-v1-protocol.js';

type Headers = Request['headers'];

/** Modes whose handler owns the response tag (transition). */
const TRANSITION_MODES: ReadonlySet<WebV1Mode> = new Set([
  'staff-enter',
  'staff-exit',
  'refresh',
  'sign-out',
]);

export type WebV1Context = Readonly<{
  purpose: WebV1Purpose;
  mode: WebV1Mode;
  expectedTag?: string;
  /** Per-request single-flight promise slots; never shared across requests. */
  resolve<T>(slot: 'player' | 'staff', factory: () => Promise<T>): Promise<T>;
  /** Tag admitted after a successful compare, if any. */
  admittedTag(): string | undefined;
}>;

type Internal = {
  context: WebV1Context;
  setOwnerHeader: (value: string) => void;
  slots: Map<'player' | 'staff', Promise<unknown>>;
  admitted?: string;
  headerWritten: boolean;
};

const CONTEXTS = new WeakMap<Headers, Internal>();

export type WebV1ContextInit = Readonly<{
  purpose: WebV1Purpose;
  mode: WebV1Mode;
  expectedTag?: string;
  /** Closed over the actual response; writes the owner header. */
  setOwnerHeader: (value: string) => void;
}>;

/** Attach once for an admitted match; replacing an existing context throws. */
export function attachWebV1Context(
  headers: Headers,
  init: WebV1ContextInit,
): WebV1Context {
  if (CONTEXTS.has(headers)) throw new Error('web v1 context already attached');
  const slots = new Map<'player' | 'staff', Promise<unknown>>();
  const internal: Internal = {
    context: undefined as unknown as WebV1Context,
    setOwnerHeader: init.setOwnerHeader,
    slots,
    headerWritten: false,
  };
  const context: WebV1Context = Object.freeze({
    purpose: init.purpose,
    mode: init.mode,
    ...(init.expectedTag !== undefined
      ? { expectedTag: init.expectedTag }
      : {}),
    resolve<T>(slot: 'player' | 'staff', factory: () => Promise<T>) {
      const existing = slots.get(slot);
      if (existing) return existing as Promise<T>;
      const created = factory();
      slots.set(slot, created);
      return created;
    },
    admittedTag: () => internal.admitted,
  });
  internal.context = context;
  LOOKUP.set(context, internal);
  CONTEXTS.set(headers, internal);
  return context;
}

/** Context for these exact headers, or undefined (legacy behavior). */
export function getWebV1Context(headers: Headers): WebV1Context | undefined {
  return CONTEXTS.get(headers)?.context;
}

function internalFor(context: WebV1Context): Internal {
  const found = LOOKUP.get(context);
  if (!found) throw new Error('unknown web v1 context');
  return found;
}
const LOOKUP = new WeakMap<WebV1Context, Internal>();

function ownerChanged(): HttpException {
  // No replacement tag in body or headers.
  return new HttpException({ code: 'web_owner_changed' }, 409);
}

/**
 * Compare the presented tag (when present) with the tag derived from actual
 * authority. Mismatch throws 409 without any replacement header. On success
 * records the admission and, for ordinary/bootstrap/stream modes, sets the
 * single derived owner header. Transition modes own their response tag via
 * `setTransitionOwnerTag`.
 */
export function admitOwner(context: WebV1Context, derivedTag: string): void {
  const internal = internalFor(context);
  if (internal.admitted !== undefined) {
    if (!webOwnerTagsEqual(internal.admitted, derivedTag)) throw ownerChanged();
    return;
  }
  if (webOwnerTagPurpose(derivedTag) !== context.purpose) {
    // Wrong-purpose authority is an owner mismatch, not a second auth mode.
    throw ownerChanged();
  }
  if (
    context.expectedTag !== undefined &&
    !webOwnerTagsEqual(context.expectedTag, derivedTag)
  ) {
    throw ownerChanged();
  }
  internal.admitted = derivedTag;
  if (!TRANSITION_MODES.has(context.mode)) writeHeader(internal, derivedTag);
}

/**
 * Transition override: lifecycle and staff enter/exit set the new owner tag
 * once, only after their own success. Ordinary modes cannot use it.
 */
export function setTransitionOwnerTag(
  context: WebV1Context,
  newTag: string,
): void {
  if (!TRANSITION_MODES.has(context.mode)) {
    throw new Error('transition owner tag not allowed for this mode');
  }
  const internal = internalFor(context);
  if (internal.headerWritten) throw new Error('owner tag already written');
  writeHeader(internal, newTag);
}

function writeHeader(internal: Internal, value: string): void {
  if (internal.headerWritten) return;
  internal.setOwnerHeader(value);
  internal.headerWritten = true;
}
