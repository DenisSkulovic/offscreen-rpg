/**
 * Shared test-only bounded typed error decoder (LIB-E1-12 R12-07). Keeps the OUTER DatabaseTransactionError category
 * and the UNDERLYING LibraryError code separate; never maps commit-unknown / lock-timeout (or any non-application DB
 * category) to a domain refusal. Recognizes real class instances only (no duck typing); the `.cause` walk is bounded
 * and cycle-safe. A specific public LibraryError('uncertain') is distinct from a caller DB `commit-unknown` category.
 */
import { DatabaseTransactionError } from '@offscreen/db';
import { LibraryError } from '@offscreen/library/server';

export const MAX_ERROR_CHAIN_DEPTH = 8;

export type DecodedNativeError = Readonly<{
  /** Category of the OUTERMOST DatabaseTransactionError in the chain head, or 'none'. */
  dbCategory: string;
  /** Code of the first LibraryError instance in the (bounded) chain, or undefined. */
  libraryCode: string | undefined;
  isLibraryError: boolean;
  isDbError: boolean;
  /** Number of chain links visited (including the head). */
  chainDepth: number;
  /** True when the walk stopped on the depth bound or a cycle while a further link existed. */
  truncated: boolean;
  /** Stable string form (see nativeErrorCode). */
  code: string;
}>;

export function decodeNativeError(e: unknown): DecodedNativeError {
  const visited = new Set<unknown>();
  const chain: unknown[] = [];
  let cur: unknown = e;
  let truncated = false;
  while (cur !== undefined && cur !== null) {
    if (visited.has(cur) || chain.length >= MAX_ERROR_CHAIN_DEPTH) { truncated = true; break; }
    visited.add(cur);
    chain.push(cur);
    cur = typeof cur === 'object' && 'cause' in (cur as object) ? (cur as { cause?: unknown }).cause : undefined;
  }
  const head = chain[0];
  const outerDb = head instanceof DatabaseTransactionError ? head : undefined;
  const inner = chain.find((x): x is LibraryError => x instanceof LibraryError);
  const libraryCode = inner === undefined ? undefined : String(inner.code);
  const dbCategory = outerDb === undefined ? 'none' : String(outerDb.category);
  let code: string;
  if (head instanceof LibraryError) code = String(head.code);
  else if (outerDb !== undefined) code = outerDb.category === 'application' && libraryCode !== undefined ? libraryCode : `db:${dbCategory}`;
  else code = head instanceof Error ? head.name : 'unknown';
  return { dbCategory, libraryCode, isLibraryError: head instanceof LibraryError, isDbError: outerDb !== undefined, chainDepth: chain.length, truncated, code };
}

/** Stable string form: LibraryError code; application-wrapped LibraryError code; else `db:<category>`; Error name; 'unknown'. */
export const nativeErrorCode = (e: unknown): string => decodeNativeError(e).code;
/** Typed database category of the thrown error ('none' when not a DatabaseTransactionError). */
export const nativeDbCategory = (e: unknown): string => decodeNativeError(e).dbCategory;
/** Bounded cause chain (cycle-safe). */
export function nativeCauseChain(e: unknown): unknown[] {
  const out: unknown[] = []; let cur: unknown = e;
  while (cur !== undefined && cur !== null && out.length < MAX_ERROR_CHAIN_DEPTH && !out.includes(cur)) {
    out.push(cur);
    cur = typeof cur === 'object' && 'cause' in (cur as object) ? (cur as { cause?: unknown }).cause : undefined;
  }
  return out;
}
