import { sql } from 'drizzle-orm';
import type { SkillSource } from '@mastra/core/workspace';
import {
  readDocumentAt,
  type EditionRef,
} from '@offscreen/document-collections';
import { readCaptureForAdmission } from '@offscreen/stories';
import { readProfileRevision, skillSourceFor } from '@offscreen/storyteller';
import type { Tx } from '@offscreen/db';
import { parseAdoptionScope } from '../publication/writer-references.js';
import type { WriterDeps } from './compose-mission.js';

export interface AtHandEntry {
  readonly path: string;
  readonly versionId: string;
  readonly title: string;
}

/** The purpose-specific, attempt-captured inputs; resolved by the owner of configuration and profiles. */
export interface WriterContext {
  readonly userId: string;
  readonly profileBody: string;
  /** Initialization: premise, settings, references. Opening: foundation and premise. Continuation: last passage and chosen intention. */
  readonly missionContext: string;
  readonly direction: string;
  readonly atHand: readonly AtHandEntry[];
  readonly references: readonly {
    readonly alias: string;
    readonly edition: EditionRef;
    /**
     * The alias being in the attempt's configuration. It runs in read-only transactions and
     * takes no row lock; composition adds the attempt's authority checks.
     */
    readonly authorizeAlias: (tx: Tx) => Promise<void>;
  }[];
  readonly skillSource?: SkillSource;
}

/** The text of one exact document version; the caller's fence already authorized the read. */
async function textAt(
  tx: Tx,
  ref: { readonly collectionId: string; readonly edition: number },
  documentId: string,
  versionId: string,
): Promise<string> {
  const read = await readDocumentAt(tx, {
    ref,
    documentId,
    versionId,
    authorize: () => Promise.resolve(undefined),
  });
  if (read.kind !== 'ok') {
    throw new Error('base document is not readable');
  }
  return read.text;
}

/** A base document's body by digest, within the working set's captured base edition. */
export const baseReader =
  (base: {
    readonly collectionId: string;
    readonly edition: number;
  }): WriterDeps['readBase'] =>
  async (tx, digest) => {
    const { rows } = await tx.execute<{
      document_id: string;
      version_id: string;
    }>(sql`
      select document_id, version_id from collection_document_version
      where collection_id = ${base.collectionId} and body_sha256 = ${digest}
        and from_edition <= ${base.edition}
        and (to_edition is null or to_edition > ${base.edition})
      limit 1`);
    const row = rows[0];
    if (row === undefined) {
      throw new Error('base document is not readable');
    }
    return textAt(tx, base, row.document_id, row.version_id);
  };

/**
 * The attempt's writer inputs (CONVERGENCE §3.1), all from the admission's configuration
 * revision and its base publication.
 */
export const loadWriterContext: WriterDeps['loadContext'] = (db, identity) =>
  db.transaction(async (tx): Promise<WriterContext> => {
    const revision = identity.configurationRevision;
    const capture = await readCaptureForAdmission(
      tx,
      identity.storyId,
      revision,
    );
    const profile = await readProfileRevision(tx, {
      profileId: capture.profile.profileId,
      revisionId: capture.profile.revisionId,
    });

    const { rows } = await tx.execute<{
      user_id: string;
      chosen_option_ordinal: number | null;
      publication_id: string | null;
      collection_edition: number | null;
      passage_document_id: string | null;
      passage_version_id: string | null;
      offered_intentions: unknown[] | null;
    }>(sql`
      select u.actor_id as user_id, m.chosen_option_ordinal, p.id as publication_id,
             p.collection_edition, p.passage_document_id, p.passage_version_id,
             p.offered_intentions
      from story_play_attempt a
      join story_play_admission m on m.id = a.admission_id
      join usage_operation u on u.id = a.usage_operation_id
      left join story_publication p
        on p.story_id = m.story_id and p.sequence = m.base_sequence
      where a.id = ${identity.attemptId}`);
    const base = rows[0];
    if (base === undefined) {
      throw new Error('attempt has no writer context');
    }

    const parts = [
      `<creative-settings>\n${JSON.stringify(capture.effectiveSettings)}\n</creative-settings>`,
    ];
    if (identity.purpose === 'initialization') {
      parts.push(
        `<premise>\n${capture.direction}\n</premise>`,
        `References: ${capture.references.map((r) => `/reference/${r.alias}`).join(', ') || 'none'}`,
      );
    } else if (identity.purpose === 'opening') {
      parts.push(
        `The committed foundation is edition ${String(identity.baseEdition)}, readable under /story.`,
        `<premise>\n${capture.direction}\n</premise>`,
      );
    } else {
      const chosen =
        base.offered_intentions?.[base.chosen_option_ordinal ?? -1];
      if (
        chosen === undefined ||
        base.collection_edition === null ||
        base.passage_document_id === null ||
        base.passage_version_id === null
      ) {
        throw new Error('continuation has no passage or chosen intention');
      }
      const passage = await textAt(
        tx,
        {
          collectionId: identity.collectionId,
          edition: base.collection_edition,
        },
        base.passage_document_id,
        base.passage_version_id,
      );
      parts.push(
        `<last-passage>\n${passage}\n</last-passage>`,
        `<chosen-intention>\n${typeof chosen === 'string' ? chosen : JSON.stringify(chosen)}\n</chosen-intention>`,
      );
    }

    // Path, version and title only; no bodies.
    const atHand: WriterContext['atHand'][number][] = [];
    if (base.publication_id !== null) {
      const { rows: held } = await tx.execute<{
        scope: string;
        document_id: string;
        version_id: string;
      }>(sql`
        select scope, document_id, version_id from story_publication_at_hand
        where publication_id = ${base.publication_id} order by ordinal`);
      for (const item of held) {
        const adopted = parseAdoptionScope(item.scope);
        const { rows: found } = await tx.execute<{
          path: string;
          title: string;
        }>(sql`
          select path, title from collection_document_version
          where collection_id = ${adopted?.collectionId ?? identity.collectionId}
            and document_id = ${item.document_id} and version_id = ${item.version_id}
          limit 1`);
        if (found[0] !== undefined) {
          atHand.push({
            path: found[0].path,
            title: found[0].title,
            versionId: item.version_id,
          });
        }
      }
    }

    return {
      userId: base.user_id,
      profileBody: profile.body,
      missionContext: parts.join('\n\n'),
      direction: capture.direction,
      atHand,
      references: capture.references.map((r) => ({
        alias: r.alias,
        edition: { collectionId: r.collectionId, edition: r.edition },
        authorizeAlias: async (inner: Tx) => {
          const { rows: adopted } = await inner.execute(sql`
            select 1 from story_configuration_reference
            where story_id = ${identity.storyId}
              and configuration_revision = ${revision} and alias = ${r.alias}`);
          if (adopted.length === 0) {
            throw new Error('reference not adopted');
          }
        },
      })),
      ...(capture.profile.skillVersionIds.length === 0
        ? {}
        : {
            skillSource: await skillSourceFor(
              db,
              capture.profile.skillVersionIds,
            ),
          }),
    };
  });
