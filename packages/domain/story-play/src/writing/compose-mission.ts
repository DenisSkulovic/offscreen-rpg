import { and, eq, inArray } from 'drizzle-orm';
import {
  editionFilesystem,
  type EditionRef,
} from '@offscreen/document-collections';
import type { Db, Tx } from '@offscreen/db';
import { createFence } from './attempts/fence.js';
import { createReadFence } from './attempts/read-fence.js';
import { readUnerasedTexts } from '../content/read.js';
import {
  storyPlayAdmission,
  storyPlayAttempt,
  workingFile,
  workingSet,
} from '../db/tables/index.js';
import { loadActiveDrafts } from '../workspace/drafts/active.js';
import {
  draftsFilesystem,
  type DraftFile,
} from '../workspace/drafts/filesystem.js';
import { workingFilesystem } from '../workspace/filesystem.js';
import {
  composeWriter,
  type SealOperation,
  type WriterMission,
  type WriterParts,
} from './compose.js';
import type { WriterContext } from './context.js';
import { workingGrepMount, type GrepMount } from './retrieval/grep.js';
import { effectiveDocuments, toWorkingPath } from '../workspace/views.js';
import { splitMountPath } from '../workspace/move.js';
import {
  draftGrepMount,
  editionGrepMount,
  grepAcrossMounts,
} from './retrieval/grep-mounts.js';
import type { WriterPurpose } from './policy.js';
import { createSettledSearch } from './retrieval/search.js';
import { createSettledHistory, type ResearchHost } from './tools/research.js';

export interface WriterAttemptIdentity {
  readonly attemptId: string;
  readonly executorRef: string;
  readonly storyId: string;
  readonly purpose: WriterPurpose;
  readonly setId: string;
  readonly collectionId: string;
  readonly baseEdition: number;
  readonly configurationRevision: number;
  readonly intent: string;
}

/** Everything a mission needs that is not derived from the attempt row. */
export interface WriterDeps {
  readonly loadContext: (
    db: Db,
    identity: WriterAttemptIdentity,
  ) => Promise<WriterContext>;
  /** A base document's body by its collection digest. */
  readonly readBase: (tx: Tx, digest: string) => Promise<string>;
  readonly seal: SealOperation;
}

/** Loads the attempt and composes its writer over the real providers. */
export async function composeWriterMission(
  db: Db,
  input: { attemptId: string; executorRef: string },
  deps: WriterDeps,
): Promise<WriterMission> {
  const [row] = await db
    .select({
      storyId: storyPlayAdmission.storyId,
      purpose: storyPlayAdmission.purpose,
      configurationRevision: storyPlayAdmission.configurationRevision,
      intent: storyPlayAdmission.intent,
      setId: workingSet.id,
      collectionId: workingSet.collectionId,
      baseEdition: workingSet.baseEdition,
    })
    .from(storyPlayAttempt)
    .innerJoin(
      storyPlayAdmission,
      eq(storyPlayAdmission.id, storyPlayAttempt.admissionId),
    )
    .innerJoin(workingSet, eq(workingSet.attemptId, storyPlayAttempt.id))
    .where(eq(storyPlayAttempt.id, input.attemptId));
  if (row === undefined || row.purpose === 'prepared-opening') {
    throw new Error('attempt has no writer mission');
  }
  const identity: WriterAttemptIdentity = {
    attemptId: input.attemptId,
    executorRef: input.executorRef,
    storyId: row.storyId,
    purpose: row.purpose,
    setId: row.setId,
    collectionId: row.collectionId,
    baseEdition: row.baseEdition,
    configurationRevision: row.configurationRevision,
    intent: row.intent,
  };
  const context = await deps.loadContext(db, identity);
  const fenceIdentity = {
    storyId: identity.storyId,
    userId: context.userId,
    attemptId: identity.attemptId,
    executorRef: identity.executorRef,
  };
  const fence = createFence(fenceIdentity);
  const readFence = createReadFence(fenceIdentity);
  const edition: EditionRef = {
    collectionId: identity.collectionId,
    edition: identity.baseEdition,
  };

  /**
   * The active drafts. An erased draft is gone by design (as in the WVW-07 overlay): it is
   * omitted from listings and matches nothing. `story_retained_draft` has no timestamp (only a
   * sequence), so `createdAt` is the fixed epoch; the drafts mount reports no meaningful
   * creation time.
   */
  const activeDrafts = (): Promise<DraftFile[]> =>
    db.transaction(async (tx) => {
      await readFence(tx);
      const drafts = await loadActiveDrafts(tx, identity.storyId);
      const texts = await readUnerasedTexts(
        tx,
        identity.storyId,
        drafts.map((d) => d.digest),
      );
      return drafts.flatMap((d) => {
        const text = texts.get(d.digest);
        return text === undefined
          ? []
          : [{ ...d, text, createdAt: new Date(0) }];
      });
    });

  const readOnlyMounts: WriterParts['readOnlyMounts'] = (disclose) => ({
    ...Object.fromEntries(
      context.references.map((r) => [
        `/reference/${r.alias}`,
        editionFilesystem({
          db,
          edition: r.edition,
          authorize: async (tx) => {
            await readFence(tx);
            await r.authorizeAlias(tx);
          },
          ...(disclose && {
            onRead: ({ documentId }) => {
              disclose({
                observation: {
                  scope: `adoption:${r.edition.collectionId}@${String(r.edition.edition)}`,
                  document_id: documentId,
                  revision: r.edition.edition,
                },
              });
            },
          }),
        }),
      ]),
    ),
    '/drafts': draftsFilesystem({
      load: activeDrafts,
      ...(disclose && {
        onRead: (draft: DraftFile) => {
          disclose({
            observation: {
              scope: 'draft',
              document_id: draft.id,
              revision: draft.createdAtSequence,
            },
            source: draft.digest,
          });
        },
      }),
    }),
  });
  const maskedIds = async (tx: Tx): Promise<Set<string>> =>
    new Set(
      (
        await tx
          .select({ id: workingFile.documentId })
          .from(workingFile)
          .where(
            and(
              eq(workingFile.workingSetId, identity.setId),
              inArray(workingFile.state, ['live', 'removed']),
            ),
          )
      ).map((r) => r.id),
    );
  const grepMounts: GrepMount[] = [
    ...(['candidate', 'scratch'] as const).map((area) =>
      workingGrepMount({
        prefix: area === 'candidate' ? '/story' : '/scratch',
        storyId: identity.storyId,
        attemptId: identity.attemptId,
        setId: identity.setId,
        area,
      }),
    ),
    // Adoption authorization is frozen with the attempt; no upstream grant is consulted.
    ...context.references.map((r) =>
      editionGrepMount({
        prefix: `/reference/${r.alias}`,
        edition: r.edition,
        authorize: r.authorizeAlias,
      }),
    ),
    draftGrepMount({ prefix: '/drafts', storyId: identity.storyId }),
  ];
  const research: ResearchHost = {
    search: createSettledSearch({
      db,
      edition,
      identity: fenceIdentity,
      setId: identity.setId,
      maskedIds,
      fence,
    }),
    history: createSettledHistory({
      db,
      edition,
      storyId: identity.storyId,
      fence,
      readFence,
    }),
  };

  return composeWriter({
    purpose: identity.purpose,
    db,
    storyId: identity.storyId,
    setId: identity.setId,
    fence,
    readFence,
    context,
    filesystemFor: (area, invocation, disclose) =>
      workingFilesystem({
        db,
        storyId: identity.storyId,
        setId: identity.setId,
        area,
        fence,
        readFence,
        invocation,
        readBase: deps.readBase,
        ...(disclose && { disclose }),
      }),
    readOnlyMounts,
    grep: (input, signal, invocation) =>
      grepAcrossMounts(
        { db, ...fenceIdentity, fence, invocation, signal },
        grepMounts,
        input,
      ),
    research,
    seal: deps.seal,
    resolveDocument: async (path) => {
      const mount = splitMountPath(path);
      const rest = mount === undefined ? undefined : toWorkingPath(mount.rest);
      if (mount === undefined || rest === undefined || rest === '') {
        return undefined;
      }
      const docs = await db.transaction(async (tx) => {
        await readFence(tx);
        return effectiveDocuments(tx, identity.setId, mount.area, {
          path: rest,
        });
      });
      const doc = docs[0];
      return doc === undefined
        ? undefined
        : {
            scope: `working:${mount.area}`,
            documentId: doc.documentId,
            revision: doc.revision,
          };
    },
  });
}
