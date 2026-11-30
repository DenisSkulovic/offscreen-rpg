/**
 * D08 E1 fixture DTO and strict compute grammar (D08-E1-01 T02).
 *
 * Realizes API-CONSTRUCTION.md section A2. Pure: no storage, network or
 * logging. The request body is never parsed with JSON.parse.
 */
import type { FixtureRoute } from '../http/route-policy.js';

export type ComputeInput = Readonly<{ left: number; right: number }>;
export type FixtureDto =
  | { readonly fixtureId: 'alpha'; readonly label: 'Alpha fixture' }
  | { readonly fixtureId: 'beta'; readonly label: 'Beta fixture' }
  | { readonly sum: number };

const MAX_COMPUTE_BYTES = 1024;
const COMPUTE_GRAMMAR =
  /^\{"left":(0|[1-9][0-9]{0,2}),"right":(0|[1-9][0-9]{0,2})\}$(?![\s\S])/;

/** Strict canonical compact grammar; null for anything else. */
export function decodeCompute(bytes: Uint8Array): ComputeInput | null {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > MAX_COMPUTE_BYTES)
    return null;
  let text: string;
  try {
    // ignoreBOM:true keeps a leading BOM in the string so the grammar rejects it.
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    return null;
  }
  const match = COMPUTE_GRAMMAR.exec(text);
  if (match === null) return null;
  return Object.freeze({ left: Number(match[1]), right: Number(match[2]) });
}

/** Exact literal or sum; call only after authorization. */
export function projectFixture(
  route: FixtureRoute,
  input: ComputeInput | null,
): FixtureDto {
  if (route === 'alpha' && input === null) {
    return Object.freeze({
      fixtureId: 'alpha',
      label: 'Alpha fixture',
    } as const);
  }
  if (route === 'beta' && input === null) {
    return Object.freeze({ fixtureId: 'beta', label: 'Beta fixture' } as const);
  }
  if (route === 'compute' && input !== null) {
    return Object.freeze({ sum: input.left + input.right });
  }
  throw new Error('d08 fixture projection mismatch');
}
