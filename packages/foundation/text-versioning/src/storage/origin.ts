import { ObjectStorageError, type ObjectStorage } from '@offscreen/object-storage';
import { MAX_PHYSICAL_BYTES } from '../encoding/physical.js';
import { TextVersioningError, type TextRevisionRef } from '../model.js';
import { captureRef, validTextId } from '../revision.js';

const PREFIX = 'text-versioning/v2/';
const CONTENT_TYPE = 'application/octet-stream';

/** Fixed genesis path for a validated text ID; keys are never built from raw caller input. */
export function genesisKey(textId: string): string {
  return `${PREFIX}${validTextId(textId)}/genesis.bin`;
}

/** Physical key from a validated ref. Generation 1 alone routes to genesis. */
export function keyFor(ref: TextRevisionRef): string {
  const r = captureRef(ref);
  if (r.generation === 1) return genesisKey(r.textId);
  return `${PREFIX}${r.textId}/revisions/${r.revisionId}.bin`;
}

async function getByKey(store: ObjectStorage, key: string): Promise<Buffer> {
  let raw: unknown;
  try {
    raw = await store.get(key, MAX_PHYSICAL_BYTES);
  } catch (error) {
    if (error instanceof ObjectStorageError) {
      if (error.code === 'missing') throw new TextVersioningError('missing');
      if (error.code === 'too-large' || error.code === 'invalid-key') {
        throw new TextVersioningError('corrupt');
      }
    }
    throw new TextVersioningError('unavailable');
  }
  // Check the size of what the adapter returned before copying it.
  if (!(raw instanceof Uint8Array) || raw.byteLength > MAX_PHYSICAL_BYTES) {
    throw new TextVersioningError('corrupt');
  }
  return Buffer.from(raw);
}

export function getPhysical(store: ObjectStorage, ref: TextRevisionRef): Promise<Buffer> {
  return getByKey(store, keyFor(ref));
}

export function getGenesisPhysical(store: ObjectStorage, textId: string): Promise<Buffer> {
  return getByKey(store, genesisKey(textId));
}

export async function putPhysical(
  store: ObjectStorage,
  ref: TextRevisionRef,
  bytes: Buffer,
): Promise<'written' | 'already-exists'> {
  const key = keyFor(ref);
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 1 || bytes.byteLength > MAX_PHYSICAL_BYTES) {
    throw new TextVersioningError('internal');
  }
  const copy = Buffer.from(bytes);
  let result: unknown;
  try {
    result = await store.putIfAbsent(key, copy, CONTENT_TYPE);
  } catch (error) {
    if (error instanceof ObjectStorageError && (error.code === 'invalid-key' || error.code === 'too-large')) {
      throw new TextVersioningError('internal');
    }
    throw new TextVersioningError('unavailable');
  }
  if (result === 'written' || result === 'already-exists') return result;
  throw new TextVersioningError('unavailable');
}
