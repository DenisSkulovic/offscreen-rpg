import type { Tx } from '@offscreen/db';
import type { EditionRef } from '@offscreen/document-collections';
import type { LibraryReadingService } from '@offscreen/library';
import type { StepContext } from '@offscreen/storyteller';
import { pathsSchema } from '../story/stored.schema.js';
import type { StoryAccessService } from '../story/story-access.service.js';
import {
  NOT_FOUND,
  type Actor,
  type Page,
  type Refusal,
} from '../story/story-play.types.js';
import type { LibraryRepository } from './library.repository.js';
import { isShown, placeVersions } from './library.rules.js';
import type {
  LibraryDocument,
  LibraryEntry,
  LibraryVersion,
  PassageAt,
  PassageLibrary,
} from './library.types.js';

type AtHand = StepContext['atHand'][number];

/** A participant's reads of a story's Libraries as of a passage, and a passage's documents at hand. */
export class LibraryService {
  constructor(
    private readonly library: Pick<
      LibraryReadingService,
      | 'listPage'
      | 'listVersions'
      | 'findEditionVersions'
      | 'readVersion'
      | 'readText'
    >,
    private readonly records: Pick<LibraryRepository, keyof LibraryRepository>,
    private readonly access: Pick<
      StoryAccessService,
      'inTransaction' | 'inSnapshot' | 'mayRead' | 'readLibraryId'
    >,
  ) {}

  /** Every document as of the passage (SP-96). */
  async listForParticipant(
    actor: Actor,
    at: PassageAt & { readonly cursor?: string },
  ): Promise<Page<LibraryEntry> | Refusal> {
    return await this.access.inTransaction(async (tx) => {
      const library = await this.findPassageLibrary(tx, actor, at);
      return library === undefined
        ? NOT_FOUND
        : await this.listPage(tx, library, at.cursor);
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
      const library = await this.findPassageLibrary(tx, actor, at);
      if (
        library === undefined ||
        !(await this.isStillThere(tx, library, at.documentId))
      ) {
        return NOT_FOUND;
      }
      const read = await this.library.readVersion(
        tx,
        library.ref,
        at.documentId,
        at.versionId,
      );
      return read === undefined ? NOT_FOUND : { ...read, content: 'present' };
    });
  }

  async readHistory(
    actor: Actor,
    at: PassageAt & { readonly documentId: string },
  ): Promise<readonly LibraryVersion[] | Refusal> {
    return await this.access.inTransaction(async (tx) => {
      const library = await this.findPassageLibrary(tx, actor, at);
      if (library === undefined) {
        return NOT_FOUND;
      }
      const { ref, setupEdition } = library;
      const versions = (
        await this.library.findEditionVersions(tx, ref, at.documentId)
      )?.filter((version) => isShown(version, setupEdition));
      if (versions === undefined || versions.length === 0) {
        return NOT_FOUND;
      }
      const passages = await this.records.listPassageEditions(tx, at.storyId);
      return placeVersions(versions, passages, setupEdition);
    });
  }

  /** The Library edition as of a passage; none where it, or at 0 a current setup, is not there. */
  async readEdition(
    storyId: string,
    passage: number,
  ): Promise<number | undefined> {
    return await this.access.inTransaction((tx) =>
      this.findEdition(tx, storyId, passage),
    );
  }

  /** SP-53: every document at hand for the passage, with its text at that passage's Library edition. */
  async readAtHand(storyId: string, passage: number): Promise<AtHand[]> {
    return await this.readAtHandAfter(storyId, passage, [passage]);
  }

  /** The same, inside the caller's transaction, which sees what it holds locked. */
  async readAtHandWithin(
    tx: Tx,
    storyId: string,
    passage: number,
  ): Promise<AtHand[]> {
    return await this.readAtHandIn(tx, storyId, passage, [passage]);
  }

  /**
   * SP-351: the documents at hand after the passage, then those after the one before it, which its
   * writer had at hand; each at the passage's own Library edition.
   */
  async readAroundPassage(storyId: string, passage: number): Promise<AtHand[]> {
    return await this.readAtHandAfter(storyId, passage, [passage, passage - 1]);
  }

  private async readAtHandAfter(
    storyId: string,
    passage: number,
    sources: readonly number[],
  ): Promise<AtHand[]> {
    return await this.access.inSnapshot((tx) =>
      this.readAtHandIn(tx, storyId, passage, sources),
    );
  }

  private async readAtHandIn(
    tx: Tx,
    storyId: string,
    passage: number,
    sources: readonly number[],
  ): Promise<AtHand[]> {
    const row = await this.records.findPassage(tx, storyId, passage);
    const libraryId = await this.access.readLibraryId(tx, storyId);
    if (row === undefined || libraryId === undefined) {
      return [];
    }
    const ref = { collectionId: libraryId, edition: row.libraryEdition ?? 0 };
    const paths = new Set<string>();
    for (const source of sources) {
      const { atHand: named = [] } =
        (await this.records.findPassage(tx, storyId, source)) ?? {};
      for (const path of pathsSchema.parse(named).sort()) {
        paths.add(path);
      }
    }
    const atHand: AtHand[] = [];
    for (const path of paths) {
      atHand.push(...(await this.readAtHandEntry(tx, ref, path)));
    }
    return atHand;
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
      ref: { collectionId: libraryId, edition: row.libraryEdition ?? 0 },
      atHand: pathsSchema.parse(row.atHand),
      setupEdition:
        passage === 0
          ? (row.libraryEdition ?? 0)
          : await this.findEdition(tx, storyId, 0),
    };
  }

  private async findEdition(
    tx: Tx,
    storyId: string,
    passage: number,
  ): Promise<number | undefined> {
    const row = await this.records.findPassage(tx, storyId, passage);
    return row === undefined ? undefined : (row.libraryEdition ?? 0);
  }

  /** SP-372: whether a document is of the current setup or later; a replacement ends all before it. */
  private async isStillThere(
    tx: Tx,
    { ref, setupEdition }: PassageLibrary,
    documentId: string,
  ): Promise<boolean> {
    if (setupEdition === undefined) {
      return true;
    }
    const newest = await this.library.listVersions(tx, ref, documentId, {
      limit: 1,
    });
    return newest?.versions.some((v) => isShown(v, setupEdition)) ?? false;
  }

  private async listPage(
    tx: Tx,
    library: PassageLibrary,
    cursor: string | undefined,
  ): Promise<Page<LibraryEntry> | Refusal> {
    const page = await this.library.listPage(tx, library.ref, cursor);
    if (page.kind !== 'ok') {
      return page.kind === 'invalid_cursor'
        ? { refused: 'invalid_request' }
        : NOT_FOUND;
    }
    const items = page.documents.map((d) => ({
      ...d,
      atHand: library.atHand.includes(d.path),
    }));
    return page.next === undefined ? { items } : { items, next: page.next };
  }

  private async readAtHandEntry(
    tx: Tx,
    ref: EditionRef,
    path: string,
  ): Promise<AtHand[]> {
    const text = await this.library.readText(tx, ref, path);
    if (text === null) {
      throw new Error(`the document at hand ${path} cannot be read`);
    }
    return text === undefined ? [] : [{ path, text }];
  }
}
