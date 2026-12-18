import { and, eq, inArray } from 'drizzle-orm';
import {
  readEditionChanges,
  type Actor,
  type EditionChange,
} from '@offscreen/document-collections';
import { story } from '@offscreen/stories/db';
import { z } from 'zod';
import type { Db, Tx } from '@offscreen/db';
import {
  PUBLICATION_DOCUMENT_ROLES,
  storyPublication,
  storyPublicationDocument,
} from '../db/tables/index.js';
import {
  INSPECTION_PAGE_BYTES,
  PUBLICATION_CHANGES_MAX,
  publicationChangesPageSchema,
  type PublicationChange,
  type PublicationChangesPage,
} from '../schemas/inspection.js';
import { inspectedRead, NOT_FOUND } from './audit.js';
import type { InspectionConfig } from './config.js';

const cursorSchema = z.tuple([z.uuid(), z.uuid(), z.uuid()]);

export const encodeChangesCursor = (
  storyId: string,
  publicationId: string,
  lastDocumentId: string,
): string =>
  Buffer.from(
    JSON.stringify([storyId, publicationId, lastDocumentId]),
    'utf8',
  ).toString('base64url');

/**
 * The last document id of a cursor, or `undefined` for a malformed one, one of another
 * story or publication, or one that is not exactly what `encodeChangesCursor` writes.
 */
export function decodeChangesCursor(
  storyId: string,
  publicationId: string,
  cursor: string,
): string | undefined {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
  const parsed = cursorSchema.safeParse(value);
  if (!parsed.success) {
    return undefined;
  }
  const [story, publication, last] = parsed.data;
  return story === storyId &&
    publication === publicationId &&
    encodeChangesCursor(story, publication, last) === cursor
    ? last
    : undefined;
}

interface DeltaRow extends Record<string, unknown> {
  readonly documentId: string;
  readonly beforeVersionId: string | null;
  readonly beforePath: string | null;
  readonly afterVersionId: string | null;
  readonly afterPath: string | null;
  readonly role: string | null;
}

/**
 * One document's change from the interval ends: entered, left, or replaced in this
 * edition. `undefined` when the row is not a change (no side) or an added or replaced
 * version has no recorded publication role.
 */
function changeOf(row: DeltaRow): PublicationChange | undefined {
  const before =
    row.beforeVersionId !== null && row.beforePath !== null
      ? { versionId: row.beforeVersionId, path: row.beforePath }
      : null;
  const after =
    row.afterVersionId !== null && row.afterPath !== null
      ? { versionId: row.afterVersionId, path: row.afterPath }
      : null;
  const role =
    PUBLICATION_DOCUMENT_ROLES.find((known) => known === row.role) ?? null;
  if (
    (role === null) !== (row.role === null) ||
    (before === null) !== (row.beforeVersionId === null) ||
    (after === null) !== (row.afterVersionId === null) ||
    (before === null && after === null) ||
    (after === null) !== (row.role === null) ||
    (before !== null && after !== null && before.versionId === after.versionId)
  ) {
    return undefined;
  }
  let kind: 'added' | 'removed' | 'changed' | 'moved';
  if (before === null) {
    kind = 'added';
  } else if (after === null) {
    kind = 'removed';
  } else if (before.path === after.path) {
    kind = 'changed';
  } else {
    kind = 'moved';
  }
  return { documentId: row.documentId, kind, before, after, role };
}

/** The publication role of each added or replaced version, read in one statement. */
async function withRoles(
  tx: Tx,
  publicationId: string,
  changes: readonly EditionChange[],
): Promise<DeltaRow[]> {
  const versionIds = changes.flatMap((c) =>
    c.after === null ? [] : [c.after.versionId],
  );
  const roles =
    versionIds.length === 0
      ? []
      : await tx
          .select({
            documentId: storyPublicationDocument.documentId,
            versionId: storyPublicationDocument.versionId,
            role: storyPublicationDocument.role,
          })
          .from(storyPublicationDocument)
          .where(
            and(
              eq(storyPublicationDocument.publicationId, publicationId),
              inArray(storyPublicationDocument.versionId, versionIds),
            ),
          );
  const roleOf = new Map(
    roles.map((r) => [`${r.documentId}/${r.versionId}`, r.role]),
  );
  const roleAt = ({ documentId, after }: EditionChange) =>
    after === null
      ? null
      : (roleOf.get(`${documentId}/${after.versionId}`) ?? null);
  return changes.map((c) => ({
    documentId: c.documentId,
    beforeVersionId: c.before?.versionId ?? null,
    beforePath: c.before?.path ?? null,
    afterVersionId: c.after?.versionId ?? null,
    afterPath: c.after?.path ?? null,
    role: roleAt(c),
  }));
}

const unavailable = (publicationId: string): PublicationChangesPage => ({
  state: 'unavailable',
  publicationId,
  coverage: 'corrupt',
});

/**
 * At most 50 changes in document-id order. A row past the page makes the cursor; a page
 * that breaks a bound or contains a malformed row is `corrupt`, never shortened.
 */
export function pageOf(
  scope: {
    storyId: string;
    publicationId: string;
    sequence: number;
    baseEdition: number;
    edition: number;
    provenance: string;
  },
  rows: readonly DeltaRow[],
): PublicationChangesPage {
  const shown = rows.slice(0, PUBLICATION_CHANGES_MAX);
  const changes: PublicationChange[] = [];
  for (const row of shown) {
    const change = changeOf(row);
    if (change === undefined) {
      return unavailable(scope.publicationId);
    }
    changes.push(change);
  }
  const last = shown.at(-1);
  const page = publicationChangesPageSchema.safeParse({
    state: 'available',
    publicationId: scope.publicationId,
    sequence: scope.sequence,
    baseEdition: scope.baseEdition,
    edition: scope.edition,
    provenance: scope.provenance,
    changes,
    nextCursor:
      rows.length > PUBLICATION_CHANGES_MAX && last !== undefined
        ? encodeChangesCursor(
            scope.storyId,
            scope.publicationId,
            last.documentId,
          )
        : null,
  });
  return page.success &&
    Buffer.byteLength(JSON.stringify(page.data), 'utf8') <=
      INSPECTION_PAGE_BYTES
    ? page.data
    : unavailable(scope.publicationId);
}

const inputSchema = z.strictObject({
  storyId: z.uuid(),
  publicationId: z.uuid(),
  after: z.string().optional(),
  requestCorrelation: z.string().min(1).max(256),
});

export type ReadPublicationChangesResult =
  | {
      readonly kind: 'ok' | 'corrupt';
      readonly page: PublicationChangesPage;
    }
  | { readonly kind: 'invalid-cursor' }
  | typeof NOT_FOUND;

/**
 * The documents the managed edition of one publication added, removed, moved or changed,
 * as committed ids and paths only (no body, title, digest or label). The publication must
 * be this story's. One audit row per request.
 */
export async function readPublicationChanges(
  db: Db,
  cfg: InspectionConfig,
  actor: Actor,
  input: {
    storyId: string;
    publicationId: string;
    after?: string | undefined;
    requestCorrelation: string;
  },
): Promise<ReadPublicationChangesResult> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    return NOT_FOUND;
  }
  const { storyId, publicationId, after, requestCorrelation } = parsed.data;
  return inspectedRead(
    db,
    cfg,
    actor,
    {
      storyId,
      object: publicationId,
      action: 'publication-changes',
      requestCorrelation,
    },
    async (tx): Promise<ReadPublicationChangesResult> => {
      const [target] = await tx
        .select({
          sequence: storyPublication.sequence,
          priorPublicationId: storyPublication.priorPublicationId,
          edition: storyPublication.collectionEdition,
          provenance: storyPublication.provenance,
          collectionId: story.managedCollectionId,
        })
        .from(storyPublication)
        .innerJoin(story, eq(story.id, storyPublication.storyId))
        .where(
          and(
            eq(storyPublication.id, publicationId),
            eq(storyPublication.storyId, storyId),
          ),
        );
      if (target === undefined) {
        return NOT_FOUND;
      }
      // The cursor is read only after the publication is known to be this story's.
      let afterDocumentId: string | undefined;
      if (after !== undefined) {
        afterDocumentId = decodeChangesCursor(storyId, publicationId, after);
        if (afterDocumentId === undefined) {
          return { kind: 'invalid-cursor' };
        }
      }
      const corrupt: ReadPublicationChangesResult = {
        kind: 'corrupt',
        page: unavailable(publicationId),
      };

      // The base is the prior publication's edition, or the empty genesis edition 0.
      let baseEdition = 0;
      if (target.sequence > 1) {
        const [prior] =
          target.priorPublicationId === null
            ? []
            : await tx
                .select({ edition: storyPublication.collectionEdition })
                .from(storyPublication)
                .where(
                  and(
                    eq(storyPublication.id, target.priorPublicationId),
                    eq(storyPublication.storyId, storyId),
                    eq(storyPublication.sequence, target.sequence - 1),
                  ),
                );
        if (prior === undefined) {
          return corrupt;
        }
        baseEdition = prior.edition;
      } else if (target.priorPublicationId !== null) {
        return corrupt;
      }
      if (target.edition !== baseEdition + 1) {
        return corrupt;
      }
      const delta = await readEditionChanges(
        tx,
        { collectionId: target.collectionId, edition: target.edition },
        { afterDocumentId, limit: PUBLICATION_CHANGES_MAX + 1 },
      );
      if (delta.kind !== 'ok') {
        return corrupt;
      }
      const rows = await withRoles(tx, publicationId, delta.changes);

      const page = pageOf(
        {
          storyId,
          publicationId,
          sequence: target.sequence,
          baseEdition,
          edition: target.edition,
          provenance: target.provenance,
        },
        rows,
      );
      return { kind: page.state === 'available' ? 'ok' : 'corrupt', page };
    },
  );
}
