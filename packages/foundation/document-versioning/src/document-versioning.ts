import type { ObjectStorage } from '@offscreen/object-storage';
import { chooseEncoding } from './encoding/adaptive.js';
import { encodeRecord, sameContent } from './logical/logical-record.js';
import {
  DocumentVersioningError,
  RECORD_FORMAT,
  type Content,
  type RevisionRecord,
  type RevisionRef,
} from './model.js';
import { putPhysical } from './storage/origin.js';
import { encodeSnapshot } from './encoding/physical.js';
import { readGenesisWinner, readVerified, type VerifiedRevision } from './storage/revision-reader.js';
import { captureCreate, captureRef, captureRevise, compatibleContent, sameRef } from './validation.js';

const MAX_IN_FLIGHT = 4;

export type CompareResult = {
  sameRevision: boolean;
  sameContent: boolean;
  left: Content;
  right: Content;
};

/** Only a fixed-code DocumentVersioningError ever escapes; anything unknown is corrupt. */
function sanitize(error: unknown): DocumentVersioningError {
  return error instanceof DocumentVersioningError ? new DocumentVersioningError(error.code) : new DocumentVersioningError('corrupt');
}

const copyRef = (r: RevisionRef): RevisionRef => ({
  documentId: r.documentId,
  revisionId: r.revisionId,
  generation: r.generation,
});

const copyValue = <T>(v: T): T => structuredClone(v);

/** After a put whose outcome may be uncertain, missing/unavailable verification is not a definitive no-write. */
function uncertain(error: unknown): DocumentVersioningError {
  const e = sanitize(error);
  return e.code === 'missing' || e.code === 'unavailable' ? new DocumentVersioningError('unavailable') : e;
}

export class DocumentVersioning {
  private inFlight = 0;

  constructor(private readonly store: ObjectStorage) {}

  /**
   * Synchronous four-permit gate: reject when saturated, capture inputs before any await,
   * and release the permit exactly once on settlement (success or fixed-code failure).
   */
  private withAdmission<T>(run: () => Promise<T>): Promise<T> {
    if (this.inFlight >= MAX_IN_FLIGHT) return Promise.reject(new DocumentVersioningError('busy'));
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

  create(input: { documentId: string; content: Content }): Promise<RevisionRef> {
    return this.withAdmission(() => {
      const captured = captureCreate(input);
      return this.doCreate(captured);
    });
  }

  revise(input: { documentId: string; expectedParent: RevisionRef; content: Content }): Promise<RevisionRef> {
    return this.withAdmission(() => {
      const captured = captureRevise(input);
      return this.doRevise(captured);
    });
  }

  read(ref: RevisionRef): Promise<{ record: RevisionRecord; bytes: Uint8Array }> {
    return this.withAdmission(() => {
      const captured = captureRef(ref);
      return this.doRead(captured);
    });
  }

  compare(left: RevisionRef, right: RevisionRef): Promise<CompareResult> {
    return this.withAdmission(() => {
      const l = captureRef(left);
      const r = captureRef(right);
      if (l.documentId !== r.documentId) throw new DocumentVersioningError('invalid-input');
      return this.doCompare(l, r);
    });
  }

  private async doCreate(captured: { documentId: string; content: Content }): Promise<RevisionRef> {
    // Phase 1 — encode genesis logical record and snapshot physical bytes.
    const requested = encodeRecord({
      format: RECORD_FORMAT,
      documentId: captured.documentId,
      generation: 1,
      parent: null,
      content: captured.content,
    });
    const physical = await encodeSnapshot(requested.bytes);

    // Phase 2 — conditional put; only `unavailable` survives to readback verification.
    try {
      await putPhysical(this.store, requested.ref, physical);
    } catch (error) {
      if (!(error instanceof DocumentVersioningError) || error.code !== 'unavailable') throw sanitize(error);
    }

    // Phase 3 — read genesis winner; match ref and bytes or refuse identity-conflict.
    let winner: VerifiedRevision;
    try {
      winner = await readGenesisWinner(this.store, captured.documentId);
    } catch (error) {
      throw uncertain(error);
    }
    if (sameRef(winner.ref, requested.ref) && winner.bytes.equals(requested.bytes)) return copyRef(requested.ref);
    throw new DocumentVersioningError('identity-conflict');
  }

  private async doRevise(captured: {
    documentId: string;
    expectedParent: RevisionRef;
    content: Content;
  }): Promise<RevisionRef> {
    // Phase 1 — verify parent ref, document scope, content compatibility; no-op when bytes unchanged.
    const parent = await readVerified(this.store, captured.expectedParent);
    if (!sameRef(parent.ref, captured.expectedParent) || parent.record.documentId !== captured.documentId) {
      throw new DocumentVersioningError('parent-mismatch');
    }
    if (!compatibleContent(parent.record.content, captured.content)) {
      throw new DocumentVersioningError('incompatible-content');
    }
    if (sameContent(parent.record.content, captured.content)) return copyRef(parent.ref);

    // Phase 2 — encode child, choose adaptive physical representation, conditional put.
    const child = encodeRecord({
      format: RECORD_FORMAT,
      documentId: captured.documentId,
      generation: parent.record.generation + 1,
      parent: copyRef(parent.ref),
      content: captured.content,
    });
    const physical = await chooseEncoding(child.bytes, child.ref, parent.anchor);

    try {
      await putPhysical(this.store, child.ref, physical);
    } catch (error) {
      if (!(error instanceof DocumentVersioningError) || error.code !== 'unavailable') throw sanitize(error);
    }

    // Phase 3 — read back exact child bytes or map uncertain verification to `unavailable`.
    let persisted: VerifiedRevision;
    try {
      persisted = await readVerified(this.store, child.ref);
    } catch (error) {
      throw uncertain(error);
    }
    if (!sameRef(persisted.ref, child.ref) || !persisted.bytes.equals(child.bytes)) {
      throw new DocumentVersioningError('corrupt');
    }
    return copyRef(child.ref);
  }

  private async doRead(ref: RevisionRef): Promise<{ record: RevisionRecord; bytes: Uint8Array }> {
    const v = await readVerified(this.store, ref);
    return { record: copyValue(v.record), bytes: new Uint8Array(v.bytes) };
  }

  private async doCompare(l: RevisionRef, r: RevisionRef): Promise<CompareResult> {
    const identical = sameRef(l, r);
    const a = await readVerified(this.store, l);
    const b = identical ? a : await readVerified(this.store, r);
    return {
      sameRevision: identical,
      sameContent: identical || sameContent(a.record.content, b.record.content),
      left: copyValue(a.record.content),
      right: copyValue(b.record.content),
    };
  }
}