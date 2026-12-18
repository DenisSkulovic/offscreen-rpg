import { and, asc, eq, ne } from 'drizzle-orm';
import {
  documentHistory,
  listDocumentsAt,
  readDocumentAt,
} from '@offscreen/document-collections';
import { readCaptureForAdmission } from '@offscreen/stories';
import type { Actor, Refusal, Tx } from '../commands/shared.js';
import { mayRead } from '../commands/story.js';
import { storyPassage } from '../db/tables/progression.js';
import { storyDocumentClass } from '../db/tables/records.js';
import type { DocumentHistoryVersion } from '@offscreen/document-collections';
import { pathsSchema } from './stored.js';
import {
  findPassage,
  notFound,
  type ContentState,
  type Page,
} from './passages.js';

export interface LibraryEntry {
  readonly documentId: string;
  readonly path: string;
  readonly versionId: string;
  readonly atHand: boolean;
}
export interface LibraryDocument {
  readonly documentId: string;
  readonly path: string;
  readonly versionId: string;
  readonly text: string;
  readonly content: ContentState;
}

const LIBRARY_PAGE = 50;
const allow = (): Promise<void> => Promise.resolve();

interface Scope {
  readonly libraryId: string;
  readonly edition: number;
  readonly atHand: readonly string[];
}

async function scopeOf(
  tx: Tx,
  actor: Actor,
  storyId: string,
  number: number,
): Promise<Scope | undefined> {
  if (!(await mayRead(tx, actor, storyId))) {
    return undefined;
  }
  const passage = await findPassage(tx, storyId, number);
  if (passage === undefined) {
    return undefined;
  }
  return {
    libraryId: (await readCaptureForAdmission(tx, storyId)).libraryId,
    edition: passage.libraryEdition ?? 0,
    atHand: pathsSchema.parse(passage.atHand),
  };
}

/** The ids of the story's spoiler-sensitive documents, which Document Collections leaves out (SP-63, SP-96). */
async function withheldIds(tx: Tx, libraryId: string): Promise<Set<string>> {
  const rows = await tx
    .select({ id: storyDocumentClass.documentId })
    .from(storyDocumentClass)
    .where(
      and(
        eq(storyDocumentClass.libraryId, libraryId),
        ne(storyDocumentClass.class, 'ordinary'),
      ),
    );
  return new Set(rows.map((r) => r.id));
}

/** A document with no class is withheld too: only a document classed ordinary is read by id (SP-96). */
async function isOrdinary(
  tx: Tx,
  libraryId: string,
  documentId: string,
): Promise<boolean> {
  const [row] = await tx
    .select({ id: storyDocumentClass.documentId })
    .from(storyDocumentClass)
    .where(
      and(
        eq(storyDocumentClass.libraryId, libraryId),
        eq(storyDocumentClass.class, 'ordinary'),
        eq(storyDocumentClass.documentId, documentId),
      ),
    );
  return row !== undefined;
}

/** The versions of a document at or before the edition, oldest first: one history query per page. */
async function versionsOf(
  tx: Tx,
  scope: Scope,
  documentId: string,
): Promise<DocumentHistoryVersion[]> {
  const ref = { collectionId: scope.libraryId, edition: scope.edition };
  const newestFirst: DocumentHistoryVersion[] = [];
  let beforeEdition: number | undefined;
  do {
    const page = await documentHistory(tx, ref, documentId, {
      authorize: allow,
      beforeEdition,
    });
    if (page.kind !== 'ok') {
      return [];
    }
    newestFirst.push(...page.versions);
    beforeEdition = page.nextBeforeEdition;
  } while (beforeEdition !== undefined);
  return newestFirst.reverse();
}

export async function readLibrary(
  tx: Tx,
  actor: Actor,
  at: { storyId: string; passage: number; cursor?: string },
): Promise<Page<LibraryEntry> | Refusal> {
  const { cursor } = at;
  const scope = await scopeOf(tx, actor, at.storyId, at.passage);
  if (scope === undefined) {
    return notFound();
  }
  const page = await listDocumentsAt(tx, {
    ref: { collectionId: scope.libraryId, edition: scope.edition },
    ...(cursor === undefined ? {} : { afterPath: cursor }),
    limit: LIBRARY_PAGE,
    maskedDocumentIds: await withheldIds(tx, scope.libraryId),
    authorize: allow,
  });
  if (page.kind === 'invalid-query') {
    // Over Document Collections' limit: a defect, never a truncated mask that would show a withheld document.
    throw new Error(
      `the Library's withheld documents were refused: ${page.reason}`,
    );
  }
  if (page.kind !== 'ok') {
    return notFound();
  }
  const items = page.documents.map((d) => ({
    documentId: d.documentId,
    path: d.path,
    versionId: d.versionId,
    atHand: scope.atHand.includes(d.path),
  }));
  return page.nextAfterPath === undefined
    ? { items }
    : { items, next: page.nextAfterPath };
}

export async function readLibraryDocument(
  tx: Tx,
  actor: Actor,
  at: {
    storyId: string;
    passage: number;
    documentId: string;
    versionId?: string;
  },
): Promise<LibraryDocument | Refusal> {
  const { documentId, versionId } = at;
  const scope = await scopeOf(tx, actor, at.storyId, at.passage);
  if (
    scope === undefined ||
    !(await isOrdinary(tx, scope.libraryId, documentId))
  ) {
    return notFound();
  }
  const versions = await versionsOf(tx, scope, documentId);
  const chosen =
    versionId === undefined
      ? versions.at(-1)
      : versions.find((v) => v.versionId === versionId);
  if (chosen === undefined) {
    return notFound();
  }
  const read = await readDocumentAt(tx, {
    ref: { collectionId: scope.libraryId, edition: chosen.fromEdition },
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

export async function readLibraryHistory(
  tx: Tx,
  actor: Actor,
  at: { storyId: string; passage: number; documentId: string },
): Promise<readonly { versionId: string; passage: number }[] | Refusal> {
  const { storyId, documentId } = at;
  const scope = await scopeOf(tx, actor, storyId, at.passage);
  if (
    scope === undefined ||
    !(await isOrdinary(tx, scope.libraryId, documentId))
  ) {
    return notFound();
  }
  const versions = await versionsOf(tx, scope, documentId);
  if (versions.length === 0) {
    return notFound();
  }
  const passages = await tx
    .select({
      number: storyPassage.number,
      edition: storyPassage.libraryEdition,
    })
    .from(storyPassage)
    .where(eq(storyPassage.storyId, storyId))
    .orderBy(asc(storyPassage.number));
  return versions.map((v) => ({
    versionId: v.versionId,
    passage:
      passages.find((p) => (p.edition ?? 0) >= v.fromEdition)?.number ?? 0,
  }));
}
