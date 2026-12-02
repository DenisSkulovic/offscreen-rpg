import { createHash } from 'node:crypto';
import type { KnowledgeView, Sha256 } from '@offscreen/library/contracts';
import { parseKnowledgeView } from '@offscreen/library/contracts';
import { LibraryError } from '@offscreen/library/server';

/**
 * Pure (database-free) strict canonical validation for private fixture rows.
 * Stored canonical bytes and digest are compared; no JSON.parse(...) as X casts.
 */

function corrupt(): never {
  throw new LibraryError('corrupt');
}

export function fixtureSha256Hex(text: string): Sha256 {
  return createHash('sha256').update(text, 'utf8').digest('hex') as Sha256;
}

/** Canonical stored form of a KnowledgeView: strict parse, then fixed-key-order JSON. */
export function canonicalKnowledgeViewText(view: unknown): string {
  let parsed: KnowledgeView;
  try {
    parsed = parseKnowledgeView(view);
  } catch {
    corrupt();
  }
  return JSON.stringify(parsed);
}

/**
 * Strictly read a stored KnowledgeView. Refuses any non-KnowledgeView shape (for example
 * OperationReservation JSON), non-canonical bytes, and a digest that differs from the
 * stored digest.
 */
export function readStoredKnowledgeView(text: string, storedDigest: string): KnowledgeView {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    corrupt();
  }
  let parsed: KnowledgeView;
  try {
    parsed = parseKnowledgeView(raw);
  } catch {
    corrupt();
  }
  if (JSON.stringify(parsed) !== text) {
    corrupt();
  }
  if (fixtureSha256Hex(text) !== storedDigest) {
    corrupt();
  }
  return parsed;
}

/** Stored text and digest must match byte-for-byte (opaque canonical payloads such as grant vectors). */
export function assertStoredTextDigest(text: string, storedDigest: string): void {
  if (fixtureSha256Hex(text) !== storedDigest) {
    corrupt();
  }
}

export type FixturePermissionShape = Readonly<{
  permissionKind: 'author' | 'attach';
  purpose: 'world' | 'rules';
  releaseId?: string | null;
  reservedCollectionId?: string | null;
  epoch?: number;
}>;

/** Mirrors the fixture_publisher_permission CHECK constraints for pure offline refusal. */
export function assertFixturePermissionShape(input: FixturePermissionShape): void {
  const kind: string = input.permissionKind;
  const purpose: string = input.purpose;
  if (kind !== 'author' && kind !== 'attach') {
    throw new LibraryError('conflict');
  }
  if (purpose !== 'world' && purpose !== 'rules') {
    throw new LibraryError('conflict');
  }
  const epoch = input.epoch ?? 1;
  if (!Number.isInteger(epoch) || epoch < 1) {
    throw new LibraryError('conflict');
  }
  const release = input.releaseId ?? null;
  const reserved = input.reservedCollectionId ?? null;
  if (kind === 'author' && (release !== null || reserved !== null)) {
    throw new LibraryError('conflict');
  }
  if (kind === 'attach' && (release === null || reserved === null)) {
    throw new LibraryError('conflict');
  }
}
