import type { Tx } from '@offscreen/db';
import type {
  DocumentCollectionServices,
  DocumentHistoryVersion,
  EditionRef,
} from '@offscreen/document-collections';
import type { StepContext } from '@offscreen/storyteller';
import { pathsSchema } from '../story/stored.schema.js';
import type { StoryAccessService } from '../story/story-access.service.js';
import type { Actor, Page, Refusal } from '../story/story-play.types.js';
import { refuse } from '../tools/tool-refusal.rules.js';
import type { LibraryRepository } from './library.repository.js';
import {
  chooseLibrary,
  chooseVersion,
  cutExcerpt,
  placeVersions,
  toPublishedChanges,
} from './library.rules.js';
import type {
  LibraryDocument,
  LibraryEntry,
  LibraryScope,
  LibraryVersion,
  LiveDocument,
  PassageAt,
  PassageLibrary,
  PublishedChanges,
} from './library.types.js';

const PAGE = 50;
const SEARCH_LIMIT = 20;
const allow = (): Promise<void> => Promise.resolve();
const notFound = (): Refusal => ({ refused: 'not_found' });

type AtHand = StepContext['atHand'][number];

/** Every read of a story's Libraries, by a participant and by the Storyteller. */
export class LibraryService {
  constructor(
    private readonly reading: Pick<
      DocumentCollectionServices['reading'],
      | 'readDocumentAt'
      | 'listDocumentsAt'
      | 'listDocumentsByPathAt'
      | 'readDocumentHistory'
      | 'readEditionChanges'
    >,
    private readonly search: Pick<
      DocumentCollectionServices['search'],
      'searchDocumentsAt'
    >,
    private readonly records: Pick<LibraryRepository, keyof LibraryRepository>,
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
        ? notFound()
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
        return notFound();
      }
      const versions = await this.listPassageVersions(
        tx,
        library,
        at.documentId,
      );
      const chosen = chooseVersion(versions, at.versionId);
      return chosen === undefined
        ? notFound()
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
        return notFound();
      }
      const versions = await this.listPassageVersions(
        tx,
        library,
        at.documentId,
      );
      if (versions.length === 0) {
        return notFound();
      }
      const passages = await this.records.listPassageEditions(tx, at.storyId);
      return placeVersions(versions, passages);
    });
  }

  /** The Storyteller's listing by path, spoiler documents included (SP-55). */
  async listDocuments(
    scope: LibraryScope,
    input: {
      readonly library?: string | undefined;
      readonly prefix?: string | undefined;
      readonly cursor?: string | undefined;
    },
  ) {
    return await this.access.inSnapshot(async (tx) => {
      const page = await this.reading.listDocumentsByPathAt(tx, {
        ref: this.requireLibrary(scope, input.library),
        limit: PAGE,
        authorize: allow,
        ...(input.prefix === undefined ? {} : { pathPrefix: input.prefix }),
        ...(input.cursor === undefined ? {} : { afterPath: input.cursor }),
      });
      if (page.kind !== 'ok') {
        return refuse('not-found');
      }
      return {
        entries: page.documents.map((d) => ({
          path: d.path,
          version: d.versionId,
        })),
        ...(page.nextAfterPath === undefined
          ? {}
          : { next: page.nextAfterPath }),
      };
    });
  }

  /** A document's text at the step's base, or at an earlier version of it. */
  async readDocument(
    scope: LibraryScope,
    input: {
      readonly path: string;
      readonly library?: string | undefined;
      readonly version?: string | undefined;
    },
  ) {
    return await this.access.inSnapshot(async (tx) => {
      const ref = this.requireLibrary(scope, input.library);
      const current = await this.requireDocument(tx, ref, input.path);
      const chosen =
        input.version === undefined
          ? undefined
          : (chooseVersion(
              await this.listVersions(tx, ref, current.documentId),
              input.version,
            ) ?? refuse('not-found'));
      const read = await this.reading.readDocumentAt(tx, {
        ref:
          chosen === undefined
            ? ref
            : { collectionId: ref.collectionId, edition: chosen.fromEdition },
        documentId: current.documentId,
        versionId: chosen?.versionId ?? current.versionId,
        authorize: allow,
      });
      return read.kind === 'ok'
        ? { path: read.path, version: read.versionId, text: read.text }
        : refuse('not-found');
    });
  }

  async searchDocuments(
    scope: LibraryScope,
    input: { readonly query: string; readonly library?: string | undefined },
  ) {
    return await this.access.inSnapshot(async (tx) => {
      const ref = this.requireLibrary(scope, input.library);
      const result = await this.search.searchDocumentsAt(tx, ref, {
        query: input.query,
        mode: 'content',
        limit: SEARCH_LIMIT,
      });
      if (result.kind !== 'ok') {
        return refuse(result.kind);
      }
      const matches = [];
      for (const item of result.items) {
        matches.push(await this.describeMatch(tx, ref, item));
      }
      return {
        matches,
        ...(result.incomplete === true ? { incomplete: true as const } : {}),
      };
    });
  }

  /** The versions of a document up to the step's base, oldest first. */
  async readVersions(
    scope: LibraryScope,
    input: { readonly path: string; readonly library?: string | undefined },
  ) {
    return await this.access.inSnapshot(async (tx) => {
      const ref = this.requireLibrary(scope, input.library);
      const current = await this.requireDocument(tx, ref, input.path);
      const versions = await this.listVersions(tx, ref, current.documentId);
      return {
        versions: versions.map((v) => ({
          version: v.versionId,
          fromEdition: v.fromEdition,
          path: v.path,
          title: v.title,
        })),
      };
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
        authorize: allow,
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
      authorize: allow,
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
    library: PassageLibrary,
    cursor: string | undefined,
  ): Promise<Page<LibraryEntry> | Refusal> {
    // Every spoiler-sensitive document the Library has had is masked, at every edition (SP-96,
    // DC-100); a publication keeps their count within the bound DC-100 accepts.
    const masked = await this.records.listSpoilers(tx, library.libraryId);
    const page = await this.reading.listDocumentsAt(tx, {
      ref: { collectionId: library.libraryId, edition: library.edition },
      ...(cursor === undefined ? {} : { afterPath: cursor }),
      limit: PAGE,
      maskedDocumentIds: new Set(masked),
      authorize: allow,
    });
    if (page.kind !== 'ok') {
      return notFound();
    }
    const items = page.documents.map((d) => ({
      documentId: d.documentId,
      path: d.path,
      versionId: d.versionId,
      atHand: library.atHand.includes(d.path),
    }));
    return page.nextAfterPath === undefined
      ? { items }
      : { items, next: page.nextAfterPath };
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
    const ordinary = await this.records.listOrdinary(tx, library.libraryId, [
      at.documentId,
    ]);
    return ordinary.has(at.documentId) ? library : undefined;
  }

  /** The versions at or before the passage's edition; none when there is no such history. */
  private async listPassageVersions(
    tx: Tx,
    { libraryId, edition }: PassageLibrary,
    documentId: string,
  ): Promise<DocumentHistoryVersion[]> {
    const ref = { collectionId: libraryId, edition };
    return (await this.findVersions(tx, ref, documentId)) ?? [];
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
      authorize: allow,
    });
    if (read.kind !== 'ok') {
      return notFound();
    }
    return {
      documentId,
      path: read.path,
      versionId: chosen.versionId,
      text: read.text,
      content: 'present',
    };
  }

  private requireLibrary(scope: LibraryScope, library?: string): EditionRef {
    return chooseLibrary(scope, library) ?? refuse('unknown-library');
  }

  private async findDocument(tx: Tx, ref: EditionRef, path: string) {
    const page = await this.reading.listDocumentsByPathAt(tx, {
      ref,
      path,
      limit: 1,
      authorize: allow,
    });
    return page.kind === 'ok' ? page.documents[0] : undefined;
  }

  /** The document at an exact path as of the edition, or a refusal. */
  private async requireDocument(tx: Tx, ref: EditionRef, path: string) {
    return (await this.findDocument(tx, ref, path)) ?? refuse('not-found');
  }

  /** The versions of a document up to the edition, oldest first: one history query per page. */
  private async findVersions(
    tx: Tx,
    ref: EditionRef,
    documentId: string,
  ): Promise<DocumentHistoryVersion[] | undefined> {
    const newestFirst: DocumentHistoryVersion[] = [];
    let beforeEdition: number | undefined;
    do {
      const page = await this.reading.readDocumentHistory(tx, ref, documentId, {
        authorize: allow,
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

  private async listVersions(tx: Tx, ref: EditionRef, documentId: string) {
    return (
      (await this.findVersions(tx, ref, documentId)) ?? refuse('not-found')
    );
  }

  private async describeMatch(
    tx: Tx,
    ref: EditionRef,
    item: {
      readonly documentId: string;
      readonly versionId: string;
      readonly path: string;
      readonly line: number | null;
    },
  ) {
    const read = await this.reading.readDocumentAt(tx, {
      ref,
      documentId: item.documentId,
      versionId: item.versionId,
      authorize: allow,
    });
    return {
      path: item.path,
      version: item.versionId,
      line: item.line,
      excerpt: read.kind === 'ok' ? cutExcerpt(read.text, item.line) : '',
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
