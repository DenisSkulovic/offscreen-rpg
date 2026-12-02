import { ObjectStorageError, type ObjectStorage } from '@offscreen/object-storage';
import { MAX_PHYSICAL_BYTES } from '../encoding/physical.js';
import { DocumentVersioningError, type RevisionRef } from '../model.js';
import { captureRef } from '../validation.js';

const PREFIX = 'document-versioning/v1/';
const CONTENT_TYPE = 'application/octet-stream';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Fixed genesis path for a validated document UUID; never manufactures a digest. */
export function genesisKey(documentId: string): string {
  if (typeof documentId !== 'string' || !UUID_V4.test(documentId)) {
    throw new DocumentVersioningError('invalid-input');
  }
  return `${PREFIX}${documentId}/genesis.bin`;
}

/** Physical key from a validated tuple. Generation 1 alone routes to genesis. */
export function keyFor(ref: RevisionRef): string {
  const r = captureRef(ref);
  if (r.generation === 1) return genesisKey(r.documentId);
  return `${PREFIX}${r.documentId}/revisions/${r.revisionId}.bin`;
}

async function getByKey(store: ObjectStorage, key: string): Promise<Buffer> {
  let raw: unknown;
  try {
    raw = await store.get(key, MAX_PHYSICAL_BYTES);
  } catch (error) {
    if (error instanceof ObjectStorageError) {
      if (error.code === 'missing') throw new DocumentVersioningError('missing');
      if (error.code === 'too-large' || error.code === 'invalid-key') {
        throw new DocumentVersioningError('corrupt');
      }
    }
    throw new DocumentVersioningError('unavailable');
  }
  if (!(raw instanceof Uint8Array)) throw new DocumentVersioningError('corrupt');
  const bytes = Buffer.from(raw);
  if (bytes.length > MAX_PHYSICAL_BYTES) throw new DocumentVersioningError('corrupt');
  return bytes;
}

export function getPhysical(store: ObjectStorage, ref: RevisionRef): Promise<Buffer> {
  return getByKey(store, keyFor(ref));
}

export function getGenesisPhysical(store: ObjectStorage, documentId: string): Promise<Buffer> {
  return getByKey(store, genesisKey(documentId));
}

export async function putPhysical(
  store: ObjectStorage,
  ref: RevisionRef,
  bytes: Buffer,
): Promise<'written' | 'already-exists'> {
  const key = keyFor(ref);
  if (!(bytes instanceof Uint8Array) || bytes.length < 1 || bytes.length > MAX_PHYSICAL_BYTES) {
    throw new DocumentVersioningError('corrupt');
  }
  const copy = Buffer.from(bytes);
  let result: unknown;
  try {
    result = await store.putIfAbsent(key, copy, CONTENT_TYPE);
  } catch (error) {
    if (error instanceof ObjectStorageError && (error.code === 'invalid-key' || error.code === 'too-large')) {
      throw new DocumentVersioningError('corrupt');
    }
    throw new DocumentVersioningError('unavailable');
  }
  if (result === 'written' || result === 'already-exists') return result;
  throw new DocumentVersioningError('unavailable');
}