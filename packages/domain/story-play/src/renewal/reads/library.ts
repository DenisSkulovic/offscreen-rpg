import { and, asc, eq, inArray, lte } from 'drizzle-orm';
import {
  listDocumentsAt,
  readDocumentAt,
} from '@offscreen/document-collections';
import { collectionDocumentVersion } from '@offscreen/document-collections/db';
import { story } from '@offscreen/stories/db';
import type { Actor, Refusal, Tx } from '../commands/shared.js';
import { storyPassage } from '../db/tables/progression.js';
import { storyDocumentClass } from '../db/tables/records.js';
import { pathsSchema } from './stored.js';
import {
  findPassage,
  notFound,
  readable,
  type ContentState,
  type Page,
} from './passages.js';

export interface LibraryEntry {
  readonly documentId: string;
  readonly path: string;
  readonly version: number;
  readonly atHand: boolean;
}
export interface LibraryDocument {
  readonly documentId: string;
  readonly path: string;
  readonly version: number;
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
  if (!(await readable(tx, actor, storyId))) {
    return undefined;
  }
  const passage = await findPassage(tx, storyId, number);
  const [root] = await tx
    .select({ library: story.managedCollectionId })
    .from(story)
    .where(eq(story.id, storyId));
  if (passage === undefined || root === undefined) {
    return undefined;
  }
  return {
    libraryId: root.library,
    edition: passage.libraryEdition ?? 0,
    atHand: pathsSchema.parse(passage.atHand),
  };
}

/** Spoiler-sensitive documents are withheld; a document with no class is withheld too (SP-63, SP-96). */
async function ordinaryIds(
  tx: Tx,
  libraryId: string,
  ids: readonly string[],
): Promise<Set<string>> {
  if (ids.length === 0) {
    return new Set();
  }
  const rows = await tx
    .select({ id: storyDocumentClass.documentId })
    .from(storyDocumentClass)
    .where(
      and(
        eq(storyDocumentClass.libraryId, libraryId),
        eq(storyDocumentClass.class, 'ordinary'),
        inArray(storyDocumentClass.documentId, [...ids]),
      ),
    );
  return new Set(rows.map((r) => r.id));
}

/** The versions of a document at or before an edition, oldest first; the index + 1 is the version number. */
async function versionsOf(tx: Tx, scope: Scope, documentId: string) {
  return await tx
    .select({
      versionId: collectionDocumentVersion.versionId,
      fromEdition: collectionDocumentVersion.fromEdition,
    })
    .from(collectionDocumentVersion)
    .where(
      and(
        eq(collectionDocumentVersion.collectionId, scope.libraryId),
        eq(collectionDocumentVersion.documentId, documentId),
        lte(collectionDocumentVersion.fromEdition, scope.edition),
      ),
    )
    .orderBy(asc(collectionDocumentVersion.fromEdition));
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
    authorize: allow,
  });
  if (page.kind !== 'ok') {
    return notFound();
  }
  const ordinary = await ordinaryIds(
    tx,
    scope.libraryId,
    page.documents.map((d) => d.documentId),
  );
  const items: LibraryEntry[] = [];
  for (const d of page.documents) {
    if (ordinary.has(d.documentId)) {
      items.push({
        documentId: d.documentId,
        path: d.path,
        version: (await versionsOf(tx, scope, d.documentId)).length,
        atHand: scope.atHand.includes(d.path),
      });
    }
  }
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
    version?: number;
  },
): Promise<LibraryDocument | Refusal> {
  const { documentId, version } = at;
  const scope = await scopeOf(tx, actor, at.storyId, at.passage);
  if (
    scope === undefined ||
    !(await ordinaryIds(tx, scope.libraryId, [documentId])).has(documentId)
  ) {
    return notFound();
  }
  const versions = await versionsOf(tx, scope, documentId);
  const chosen =
    version === undefined ? versions.at(-1) : versions[version - 1];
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
    version: versions.indexOf(chosen) + 1,
    text: read.text,
    content: 'present',
  };
}

export async function readLibraryHistory(
  tx: Tx,
  actor: Actor,
  at: { storyId: string; passage: number; documentId: string },
): Promise<readonly { version: number; passage: number }[] | Refusal> {
  const { storyId, documentId } = at;
  const scope = await scopeOf(tx, actor, storyId, at.passage);
  if (
    scope === undefined ||
    !(await ordinaryIds(tx, scope.libraryId, [documentId])).has(documentId)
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
  return versions.map((v, i) => ({
    version: i + 1,
    passage:
      passages.find((p) => (p.edition ?? 0) >= v.fromEdition)?.number ?? 0,
  }));
}
