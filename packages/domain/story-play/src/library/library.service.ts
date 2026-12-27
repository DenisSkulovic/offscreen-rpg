import type { Tx } from '@offscreen/db';
import type {
  DocumentHistoryVersion,
  EditionRef,
} from '@offscreen/document-collections';
import type { StepContext } from '@offscreen/storyteller';
import { pathsSchema } from '../story/stored.schema.js';
import type { StoryAccessService } from '../story/story-access.service.js';
import {
  NOT_FOUND,
  type Actor,
  type Page,
  type Refusal,
} from '../story/story-play.types.js';
import type { DocumentClassRepository } from './document-class.repository.js';
import type { LibraryRepository } from './library.repository.js';
import {
  allowRead,
  chooseVersion,
  isLiveAt,
  placeVersions,
  toPublishedChanges,
} from './library.rules.js';
import type {
  LibraryDocument,
  LibraryEntry,
  LibraryReading,
  LibraryVersion,
  LiveDocument,
  PassageAt,
  PassageLibrary,
  PublishedChanges,
} from './library.types.js';

const PAGE = 50;

type AtHand = StepContext['atHand'][number];

/** A participant's reads of a story's Libraries, and the plain reads of an edition. */
export class LibraryService {
  constructor(
    private readonly reading: LibraryReading,
    private readonly records: Pick<LibraryRepository, keyof LibraryRepository>,
    private readonly classes: Pick<
      DocumentClassRepository,
      'listOrdinary' | 'listSpoilers'
    >,
    private readonly access: Pick<
      StoryAccessService,
      'inTransaction' | 'inSnapshot' | 'mayRead' | 'readLibraryId'
    >,
  ) {}

  /** The documents as of the passage; spoiler-sensitive ones are neither listed nor counted (SP-96). */
  async listForParticipant(
    actor: Actor,
    at: PassageAt & { readonly cursor?: string },
  ): Promise<Page<LibraryEntry> | Refusal> {
    return await this.access.inTransaction(async (tx) => {
      const library = await this.findPassageLibrary(tx, actor, at);
      return library === undefined
        ? NOT_FOUND
        : await this.listUnmasked(tx, library, at.cursor);
    });
  }

  async readForParticipant(
    actor: Actor,
    at: PassageAt & {
      readonly documentId: string;
      readonly versionId?: string;
    },
  ): Promise<LibraryDocument | Refusal> {
    return await this.access.inTransaction(async (tx) => {
      const library = await this.findOrdinary(tx, actor, at);
      if (library === undefined) {
        return NOT_FOUND;
      }
      const versions = await this.listParticipantVersions(
        tx,
        library,
        at.documentId,
      );
      const chosen = chooseVersion(versions, at.versionId);
      return chosen === undefined
        ? NOT_FOUND
        : await this.readVersion(tx, library.libraryId, at.documentId, chosen);
    });
  }

  async readHistory(
    actor: Actor,
    at: PassageAt & { readonly documentId: string },
  ): Promise<readonly LibraryVersion[] | Refusal> {
    return await this.access.inTransaction(async (tx) => {
      const library = await this.findOrdinary(tx, actor, at);
      if (library === undefined) {
        return NOT_FOUND;
      }
      const versions = await this.listParticipantVersions(
        tx,
        library,
        at.documentId,
      );
      if (versions.length === 0) {
        return NOT_FOUND;
      }
      const passages = await this.records.listPassageEditions(tx, at.storyId);
      return placeVersions(versions, passages);
    });
  }

  /**
   * SP-53: every document at hand for the passage, with its text at that passage's Library edition.
   * This is the Storyteller's read, so spoiler classes, which limit what a participant sees, do not
   * apply.
   */
  async readAtHand(storyId: string, passage: number): Promise<AtHand[]> {
    return await this.access.inSnapshot(async (tx) => {
      const row = await this.records.findPassage(tx, storyId, passage);
      const libraryId = await this.access.readLibraryId(tx, storyId);
      if (row === undefined || libraryId === undefined) {
        return [];
      }
      const ref = {
        collectionId: libraryId,
        edition: row.libraryEdition ?? 0,
      };
      const paths = [...new Set(pathsSchema.parse(row.atHand))].sort();
      const atHand: AtHand[] = [];
      for (const path of paths) {
        atHand.push(...(await this.readAtHandEntry(tx, ref, path)));
      }
      return atHand;
    });
  }

  /** The live documents of an edition of a story's Library, by path. */
  async listLive(tx: Tx, ref: EditionRef): Promise<Map<string, LiveDocument>> {
    const live = new Map<string, LiveDocument>();
    let afterPath: string | undefined;
    do {
      const page = await this.reading.listDocumentsAt(tx, {
        ref,
        ...(afterPath === undefined ? {} : { afterPath }),
        authorize: allowRead,
      });
      if (page.kind !== 'ok') {
        throw new Error('the story Library edition is missing');
      }
      for (const d of page.documents) {
        const { documentId, versionId, digest } = d;
        live.set(d.path, { documentId, versionId, digest });
      }
      afterPath = page.nextAfterPath;
    } while (afterPath !== undefined);
    return live;
  }

  /** The document at an exact path as of the edition, if there is one. */
  async findDocument(tx: Tx, ref: EditionRef, path: string) {
    const page = await this.reading.listDocumentsByPathAt(tx, {
      ref,
      path,
      limit: 1,
      authorize: allowRead,
    });
    return page.kind === 'ok' ? page.documents[0] : undefined;
  }

  /** The versions of a document up to the edition, oldest first: one history query per page. */
  async findEditionVersions(
    tx: Tx,
    ref: EditionRef,
    documentId: string,
  ): Promise<DocumentHistoryVersion[] | undefined> {
    const newestFirst: DocumentHistoryVersion[] = [];
    let beforeEdition: number | undefined;
    do {
      const page = await this.reading.readDocumentHistory(tx, ref, documentId, {
        authorize: allowRead,
        beforeEdition,
      });
      if (page.kind !== 'ok') {
        return undefined;
      }
      newestFirst.push(...page.versions);
      beforeEdition = page.nextBeforeEdition;
    } while (beforeEdition !== undefined);
    return newestFirst.reverse();
  }

  /** The text at a path as of the edition: undefined without a document there, null when unreadable. */
  async readText(
    tx: Tx,
    ref: EditionRef,
    path: string,
  ): Promise<string | null | undefined> {
    const found = await this.findDocument(tx, ref, path);
    if (found === undefined) {
      return undefined;
    }
    const read = await this.reading.readDocumentAt(tx, {
      ref,
      documentId: found.documentId,
      versionId: found.versionId,
      authorize: allowRead,
    });
    return read.kind === 'ok' ? read.text : null;
  }

  /**
   * The documents one edition changed (SP-147). Paths and ids only: bodies are never part of this
   * read. Undefined when the edition does not exist.
   */
  async readChanges(
    tx: Tx,
    ref: EditionRef,
    cursor?: string,
  ): Promise<PublishedChanges | undefined> {
    const read = await this.reading.readEditionChanges(tx, ref, {
      afterDocumentId: cursor,
      limit: PAGE + 1,
    });
    if (read.kind !== 'ok') {
      return undefined;
    }
    return toPublishedChanges(read.changes, PAGE);
  }

  /** None for a person who may not read the story, or a passage that is not there. */
  private async findPassageLibrary(
    tx: Tx,
    actor: Actor,
    { storyId, passage }: PassageAt,
  ): Promise<PassageLibrary | undefined> {
    if (!(await this.access.mayRead(tx, actor, storyId))) {
      return undefined;
    }
    const row = await this.records.findPassage(tx, storyId, passage);
    if (row === undefined) {
      return undefined;
    }
    const libraryId = await this.access.readLibraryId(tx, storyId);
    if (libraryId === undefined) {
      return undefined;
    }
    return {
      libraryId,
      edition: row.libraryEdition ?? 0,
      atHand: pathsSchema.parse(row.atHand),
    };
  }

  private async listUnmasked(
    tx: Tx,
    { libraryId, edition, atHand }: PassageLibrary,
    cursor: string | undefined,
  ): Promise<Page<LibraryEntry> | Refusal> {
    const ref = { collectionId: libraryId, edition };
    // Every spoiler-sensitive document the Library has had is masked, at every edition (SP-96,
    // DC-100); a publication keeps their count within the bound DC-100 accepts.
    const masked = new Set(await this.classes.listSpoilers(tx, libraryId));
    const afterPath =
      cursor === undefined
        ? undefined
        : await this.findUnmaskedPath(tx, ref, cursor, masked);
    if (cursor !== undefined && afterPath === undefined) {
      return { refused: 'invalid_request' };
    }
    const page = await this.reading.listDocumentsAt(tx, {
      ref,
      ...(afterPath === undefined ? {} : { afterPath }),
      limit: PAGE,
      maskedDocumentIds: masked,
      authorize: allowRead,
    });
    if (page.kind !== 'ok') {
      return NOT_FOUND;
    }
    const items = page.documents.map((d) => ({
      documentId: d.documentId,
      path: d.path,
      versionId: d.versionId,
      atHand: atHand.includes(d.path),
    }));
    const last = items.at(-1);
    return page.nextAfterPath === undefined || last === undefined
      ? { items }
      : { items, next: last.documentId };
  }

  /** Where the document stands in the list; none for any id the list does not show (SP-306). */
  private async findUnmaskedPath(
    tx: Tx,
    ref: EditionRef,
    documentId: string,
    masked: ReadonlySet<string>,
  ): Promise<string | undefined> {
    const read = await this.reading.readDocumentHistory(tx, ref, documentId, {
      authorize: allowRead,
      limit: 1,
      maskedDocumentIds: masked,
    });
    const newest = read.kind === 'ok' ? read.versions[0] : undefined;
    return newest !== undefined && isLiveAt(newest, ref.edition)
      ? newest.path
      : undefined;
  }

  /**
   * The one rule for what a participant may read: a document classed ordinary. A spoiler-sensitive
   * document, and one with no class, is withheld from the listing and from a read by id (SP-96).
   */
  private async findOrdinary(
    tx: Tx,
    actor: Actor,
    at: PassageAt & { readonly documentId: string },
  ): Promise<PassageLibrary | undefined> {
    const library = await this.findPassageLibrary(tx, actor, at);
    if (library === undefined) {
      return undefined;
    }
    const ordinary = await this.classes.listOrdinary(tx, library.libraryId, [
      at.documentId,
    ]);
    return ordinary.has(at.documentId) ? library : undefined;
  }

  /** The versions at or before the passage's edition; none when there is no such history. */
  private async listParticipantVersions(
    tx: Tx,
    { libraryId, edition }: PassageLibrary,
    documentId: string,
  ): Promise<DocumentHistoryVersion[]> {
    const ref = { collectionId: libraryId, edition };
    return (await this.findEditionVersions(tx, ref, documentId)) ?? [];
  }

  private async readVersion(
    tx: Tx,
    libraryId: string,
    documentId: string,
    chosen: DocumentHistoryVersion,
  ): Promise<LibraryDocument | Refusal> {
    const read = await this.reading.readDocumentAt(tx, {
      ref: { collectionId: libraryId, edition: chosen.fromEdition },
      documentId,
      versionId: chosen.versionId,
      authorize: allowRead,
    });
    if (read.kind !== 'ok') {
      return NOT_FOUND;
    }
    return {
      documentId,
      path: read.path,
      versionId: chosen.versionId,
      text: read.text,
      content: 'present',
    };
  }

  private async readAtHandEntry(
    tx: Tx,
    ref: EditionRef,
    path: string,
  ): Promise<AtHand[]> {
    const text = await this.readText(tx, ref, path);
    if (text === null) {
      throw new Error(`the document at hand ${path} cannot be read`);
    }
    return text === undefined ? [] : [{ path, text }];
  }
}
