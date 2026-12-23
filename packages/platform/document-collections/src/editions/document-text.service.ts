import type { Tx } from '@offscreen/db';
import type { BodyReadService } from '../bodies/body-read.service.js';
import { NOT_AVAILABLE } from '../operations/operation.types.js';
import type { EditionDocumentRepository } from './edition-document.repository.js';
import type { DocumentRead, EditionRef, TextRange } from './edition.types.js';
import { sliceUtf16 } from './range.rules.js';

/** One document to read at an edition; `versionId` pins the version. */
export interface DocumentSelection {
  readonly documentId: string;
  readonly versionId?: string | undefined;
  readonly range?: TextRange | undefined;
}

/** Reads one live document with its verified body, for every form of admission. */
export class DocumentTextService {
  constructor(
    private readonly documents: Pick<EditionDocumentRepository, 'findLive'>,
    private readonly bodies: Pick<BodyReadService, 'readBody'>,
  ) {}

  async readLive(
    tx: Tx,
    ref: EditionRef,
    { documentId, versionId, range }: DocumentSelection,
  ): Promise<DocumentRead> {
    const row = await this.documents.findLive(tx, ref, documentId, versionId);
    if (row === undefined) {
      return NOT_AVAILABLE;
    }
    const text = await this.bodies.readBody(tx, ref.collectionId, row.textId);
    const slice =
      range === undefined
        ? ({ kind: 'ok', text } as const)
        : sliceUtf16(text, range.start, range.end);
    if (slice.kind === 'invalid-range') {
      return slice;
    }
    const { textId: _, ...summary } = row;
    return {
      kind: 'ok',
      ...summary,
      text: slice.text,
      utf16Length: text.length,
    };
  }
}
