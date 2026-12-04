import type { ObjectStorage } from '@offscreen/object-storage';
import { chooseEncoding } from './encoding/adaptive.js';
import { encodeSnapshot } from './encoding/physical.js';
import { TextVersioningError, type TextRevision, type TextRevisionRef } from './model.js';
import { captureRef, captureText, copyRef, encodeRevision, sameRef, validTextId } from './revision.js';
import { putPhysical } from './storage/origin.js';
import { readGenesisWinner, readVerified, type VerifiedRevision } from './storage/revision-reader.js';

const MAX_IN_FLIGHT = 4;

/** Only a fixed-code TextVersioningError ever escapes; an unexpected computation defect is `internal`. */
function sanitize(error: unknown): TextVersioningError {
  return error instanceof TextVersioningError ? new TextVersioningError(error.code) : new TextVersioningError('internal');
}

/** After a put whose outcome may be uncertain, missing/unavailable verification is not a definitive no-write. */
function uncertain(error: unknown): TextVersioningError {
  const e = sanitize(error);
  return e.code === 'missing' || e.code === 'unavailable' ? new TextVersioningError('unavailable') : e;
}

/**
 * Immutable exact-text revisions over an injected private `ObjectStorage`: `create`, `revise` and `read`.
 * It owns no head, branch, authorization, publication or cache; callers own those.
 */
export class TextVersioning {
  private inFlight = 0;

  constructor(private readonly store: ObjectStorage) {}

  /**
   * Synchronous four-permit gate: reject when saturated, capture inputs before any await,
   * and release the permit exactly once when the real operation settles.
   */
  private withAdmission<T>(run: () => Promise<T>): Promise<T> {
    if (this.inFlight >= MAX_IN_FLIGHT) return Promise.reject(new TextVersioningError('busy'));
    this.inFlight += 1;
    let result: Promise<T>;
    try {
      result = run();
    } catch (error) {
      this.inFlight -= 1;
      return Promise.reject(sanitize(error));
    }
    return result.then(
      (value) => {
        this.inFlight -= 1;
        return value;
      },
      (error: unknown) => {
        this.inFlight -= 1;
        throw sanitize(error);
      },
    );
  }

  create(textId: string, text: string): Promise<TextRevisionRef> {
    return this.withAdmission(() => {
      const id = validTextId(textId);
      const body = captureText(text);
      return this.doCreate(id, body);
    });
  }

  revise(parent: TextRevisionRef, text: string): Promise<TextRevisionRef> {
    return this.withAdmission(() => {
      const ref = captureRef(parent);
      const body = captureText(text);
      return this.doRevise(ref, body);
    });
  }

  read(ref: TextRevisionRef): Promise<TextRevision> {
    return this.withAdmission(() => {
      const captured = captureRef(ref);
      return this.doRead(captured);
    });
  }

  private async doCreate(textId: string, text: string): Promise<TextRevisionRef> {
    // Phase 1 — encode the genesis revision and its snapshot object.
    const requested = encodeRevision(textId, 1, null, text);
    const physical = await encodeSnapshot(requested.bytes);

    // Phase 2 — conditional put; only `unavailable` survives to readback verification.
    try {
      await putPhysical(this.store, requested.ref, physical);
    } catch (error) {
      if (!(error instanceof TextVersioningError) || error.code !== 'unavailable') throw sanitize(error);
    }

    // Phase 3 — verify the actual winner: same logical bytes succeed, a different valid genesis conflicts.
    let winner: VerifiedRevision;
    try {
      winner = await readGenesisWinner(this.store, textId);
    } catch (error) {
      throw uncertain(error);
    }
    if (sameRef(winner.ref, requested.ref) && winner.bytes.equals(requested.bytes)) return copyRef(requested.ref);
    throw new TextVersioningError('identity-conflict');
  }

  private async doRevise(parentRef: TextRevisionRef, text: string): Promise<TextRevisionRef> {
    // Phase 1 — verify the parent; identical exact text is a no-op returning the verified parent.
    const parent = await readVerified(this.store, parentRef);
    if (parent.text === text) return copyRef(parent.ref);
    if (parent.ref.generation >= Number.MAX_SAFE_INTEGER) throw new TextVersioningError('too-large');

    // Phase 2 — encode the child, choose the physical representation, conditional put.
    const child = encodeRevision(parent.ref.textId, parent.ref.generation + 1, parent.ref, text);
    const physical = await chooseEncoding(child.bytes, child.ref, parent.anchor);
    try {
      await putPhysical(this.store, child.ref, physical);
    } catch (error) {
      if (!(error instanceof TextVersioningError) || error.code !== 'unavailable') throw sanitize(error);
    }

    // Phase 3 — one bounded readback of the exact child; missing or unavailable is unknown, not a no-write.
    let persisted: VerifiedRevision;
    try {
      persisted = await readVerified(this.store, child.ref);
    } catch (error) {
      throw uncertain(error);
    }
    if (!sameRef(persisted.ref, child.ref) || !persisted.bytes.equals(child.bytes)) {
      throw new TextVersioningError('corrupt');
    }
    return copyRef(child.ref);
  }

  private async doRead(ref: TextRevisionRef): Promise<TextRevision> {
    const v = await readVerified(this.store, ref);
    return { ref: copyRef(v.ref), parent: v.parent === null ? null : copyRef(v.parent), text: v.text };
  }
}
