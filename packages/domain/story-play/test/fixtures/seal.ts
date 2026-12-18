// Helpers for the seal and writer-composition native suite (WVW-08 T06b part 2). Raw SQL only for
// setup no source function performs (publications, retained drafts, fault injection).
import { createHash, randomUUID } from 'node:crypto';
import type {
  ProposedCall,
  StepObservation,
  TurnPorts,
} from '@offscreen/agents/turn';
import { readDocument } from '@offscreen/document-collections';
import type {
  Invocation,
  Observation,
} from '../../src/legacy/writing/tool-effects/records.js';
import { createFence } from '../../src/legacy/writing/attempts/fence.js';
import type { Proposal } from '../../src/legacy/publication/proposal.js';
import type { WriterPurpose } from '../../src/legacy/writing/policy.js';
import type {
  SealContext,
  SealedProposal,
} from '../../src/legacy/publication/submit-proposal.js';
import { WRITER_PURPOSES } from '../../src/legacy/writing/policy.js';
import type { WriterMission } from '../../src/legacy/writing/compose.js';
import { insertPublication, seedFoundation } from './publication.js';
import type { Client } from 'pg';
import { z } from 'zod';
import type { Tx } from '@offscreen/db';
import type { StoryPlayFixture } from './postgres.js';
import {
  identityOf,
  openWorking,
  seedNextAdmission,
  sha256,
  withMigrator,
  type WorkingHarness,
} from './rows.js';

export const digest = (text: string): string =>
  createHash('sha256').update(text, 'utf8').digest('hex');

export const intentions = [{ label: 'Go on', intent: 'Continue the scene.' }];

/** The seal context of a harness: its own fence and base edition. */
export function sealContext(
  h: WorkingHarness,
  purpose: WriterPurpose = 'opening',
): SealContext {
  return {
    db: h.fx.runtime,
    storyId: h.storyId,
    attemptId: h.attemptId,
    setId: h.setId,
    purpose,
    baseEdition: h.base.edition,
    fence: createFence(identityOf(h)),
    // Far enough ahead that the suites never reach it.
    deadline: new Date(Date.now() + 60 * 60_000),
  };
}

export interface Probe {
  readonly invocation: Invocation;
  readonly observed: Observation[];
}

let probes = 0;
/** One `submit_proposal` invocation with a recorded observation sink. */
export function sealInvocation(effectKey?: string, intent?: string): Probe {
  probes += 1;
  const key =
    effectKey ?? `seal-${probes.toString()}-${randomUUID().slice(0, 6)}`;
  const observed: Observation[] = [];
  return {
    observed,
    invocation: {
      effectKey: key,
      intentSha256: sha256(intent ?? `intent:${key}`),
      toolName: 'submit_proposal',
      toolVersion: '1',
      observe: (o) => observed.push(o),
    },
  };
}

type Extra = Partial<{
  changes: Proposal['changes'];
  privateRetain: string[];
  releaseDrafts: string[];
}>;

/** An opening/continuation proposal that selects `path` as the passage. */
export function openingProposal(
  passage:
    { kind: 'direct'; text: string } | { kind: 'selected-file'; path: string },
  extra: Extra = {},
): Proposal {
  // `Proposal` is the common shape of every purpose; the passage fields are the opening extras.
  const proposal = {
    passage,
    changes: extra.changes ?? [],
    privateRetain: extra.privateRetain ?? [],
    releaseDrafts: extra.releaseDrafts ?? [],
    offeredIntentions: intentions,
  };
  return proposal;
}

/** An initialization proposal (no passage, no intentions). */
export function initProposal(extra: Extra = {}): Proposal {
  return {
    changes: [],
    privateRetain: [],
    releaseDrafts: [],
    ...extra,
  };
}

const storedProposalSchema = z.strictObject({
  purpose: z.enum(WRITER_PURPOSES),
  baseEdition: z.number(),
  changes: z.array(
    z.strictObject({
      documentId: z.string(),
      kind: z.enum(['added', 'modified', 'moved', 'removed']),
      baseVersionId: z.string().nullable(),
      path: z.string().nullable(),
      bodySha256: z.string().nullable(),
      revision: z.number(),
    }),
  ),
  passage: z
    .strictObject({
      kind: z.enum(['direct', 'selected-file']),
      digest: z.string(),
      documentId: z.string().nullable(),
      baseVersionId: z.string().nullable(),
      path: z.string().nullable(),
      revision: z.number().nullable(),
    })
    .nullable(),
  offeredIntentions: z.json(),
  privateRetain: z.array(
    z.strictObject({
      path: z.string(),
      digest: z.string(),
      byteLength: z.number(),
    }),
  ),
  releaseDrafts: z.array(z.string()),
});

/** The stored sealed proposal of an attempt row, checked against its shape. */
export function storedProposal(row: {
  sealed_proposal: Record<string, unknown> | null;
}): SealedProposal {
  return storedProposalSchema.parse(row.sealed_proposal);
}

/** The attempt's seal-relevant row. */
export async function attemptRow(h: WorkingHarness): Promise<{
  status: string;
  sealed_digest: string | null;
  sealed_proposal: Record<string, unknown> | null;
}> {
  return withMigrator(h.fx, async (c) => {
    const result = await c.query<{
      status: string;
      sealed_digest: string | null;
      sealed_proposal: Record<string, unknown> | null;
    }>(
      'select status, sealed_digest, sealed_proposal from story_play_attempt where id = $1',
      [h.attemptId],
    );
    const row = result.rows[0];
    if (row === undefined) {
      throw new Error(`no attempt row ${h.attemptId}`);
    }
    return row;
  });
}

/** Seal receipts and effect rows of the attempt. */
export async function sealFacts(
  h: WorkingHarness,
  effectKey: string,
): Promise<{ receipts: number; effectStatus: string | undefined }> {
  return withMigrator(h.fx, async (c) => {
    const r = await c.query<{ n: number }>(
      `select count(*)::int as n from working_receipt where working_set_id = $1 and effect_key = $2`,
      [h.setId, effectKey],
    );
    const e = await c.query<{ status: string }>(
      `select status from story_play_tool_effect where attempt_id = $1 and effect_key = $2`,
      [h.attemptId, effectKey],
    );
    const receiptRow = r.rows[0];
    const effectRow = e.rows[0];
    return {
      receipts: receiptRow === undefined ? 0 : receiptRow.n,
      effectStatus: effectRow?.status,
    };
  });
}

export async function contentRowCount(
  h: WorkingHarness,
  text: string,
): Promise<number> {
  return withMigrator(h.fx, async (c) => {
    const result = await c.query<{ n: number }>(
      'select count(*)::int as n from story_play_content where story_id = $1 and digest = $2',
      [h.storyId, digest(text)],
    );
    const row = result.rows[0];
    if (row === undefined) {
      return 0;
    }
    return row.n;
  });
}

/**
 * Publishes the story's foundation as the migrator and records `documentId` as its `role`
 * document (the passage-protection relation under test). Returns the publication id.
 */
export async function recordPublishedDocument(
  h: WorkingHarness,
  documents: readonly { documentId: string; role: 'passage' | 'supporting' }[],
  publicationId?: string,
): Promise<string> {
  return withMigrator(h.fx, async (c) => {
    const id =
      publicationId ??
      (await insertPublication(c, {
        storyId: h.storyId,
        admissionId: h.admissionId,
        attemptId: h.attemptId,
        sequence: 1,
        kind: 'foundation',
      }));
    for (const d of documents) {
      await c.query(
        `insert into story_publication_document (publication_id, document_id, version_id, role) values ($1, $2, $3, $4)`,
        [id, d.documentId, randomUUID(), d.role],
      );
    }
    return id;
  });
}

/** A story_play_content row with a claimed size (capacity is read from `byte_length`). */
export async function insertContentRow(
  h: Pick<WorkingHarness, 'fx'>,
  storyId: string,
  text: string,
  byteLength: number,
): Promise<string> {
  const d = digest(text);
  await withMigrator(h.fx, (c) =>
    c.query(
      `insert into story_play_content (story_id, digest, media_type, byte_length, encoding, depth, chain_bytes, payload, class)
       values ($1, $2, 'text/plain', $3, 'raw', 0, $3, 'x', 'authoritative')
       on conflict do nothing`,
      [storyId, d, byteLength],
    ),
  );
  return d;
}

/** `count` active retained drafts of the story, all on one content row of `byteLength` bytes. Returns their ids. */
export async function insertActiveDrafts(
  h: Pick<WorkingHarness, 'fx'>,
  storyId: string,
  count: number,
  byteLength: number,
  paths?: readonly string[],
): Promise<string[]> {
  const d = await insertContentRow(
    h,
    storyId,
    `draft-body-${storyId}-${byteLength.toString()}`,
    byteLength,
  );
  const ids: string[] = [];
  await withMigrator(h.fx, async (c) => {
    for (let i = 0; i < count; i += 1) {
      const id = randomUUID();
      ids.push(id);
      await c.query(
        `insert into story_retained_draft (id, story_id, path, content_digest, created_at_sequence) values ($1, $2, $3, $4, 1)`,
        [id, storyId, paths?.[i] ?? `draft-${i.toString()}.md`, d],
      );
    }
  });
  return ids;
}

/** A base-document reader over the harness's collection, keyed by its collection digest. */
export function baseReader(h: WorkingHarness): {
  readBase: (tx: Tx, digest: string) => Promise<string>;
  calls: string[];
} {
  const byDigest = new Map(
    [...h.base.documents.values()].map((d) => [d.digest, d.documentId]),
  );
  const calls: string[] = [];
  return {
    calls,
    readBase: async (tx, wanted) => {
      calls.push(wanted);
      const documentId = byDigest.get(wanted);
      if (documentId === undefined) {
        throw new Error(`no base document ${wanted}`);
      }
      const r = await readDocument(tx, h.owner, {
        ref: { collectionId: h.base.collectionId, edition: h.base.edition },
        documentId,
      });
      if (r.kind !== 'ok') {
        throw new Error(`base read: ${r.kind}`);
      }
      return r.text;
    },
  };
}

export const toolCall = (
  id: string,
  toolName: string,
  input: ProposedCall['input'],
): ProposedCall => ({ toolCallId: id, toolName, input });

export const proposals = (...calls: ProposedCall[]): StepObservation => ({
  kind: 'proposals',
  calls,
  responseMessages: [
    {
      role: 'assistant',
      content: calls.map((c) => ({
        type: 'tool-call',
        toolCallId: c.toolCallId,
        toolName: c.toolName,
        input: c.input,
      })),
    },
  ],
});

/** Scripted ports over the mission's real bindings; no model, no network. Records effect keys per tool. */
export function scriptedPorts(
  mission: WriterMission,
  generate: ReturnType<typeof proposals>[],
): {
  ports: TurnPorts;
  log: { name: string; kind: string; effectKey: string; outcome: unknown }[];
} {
  const log: {
    name: string;
    kind: string;
    effectKey: string;
    outcome: unknown;
  }[] = [];
  let step = 0;
  const ports: TurnPorts = {
    generateStep() {
      const entry = generate[step++];
      if (entry === undefined) {
        throw new Error('unscripted generateStep');
      }
      return Promise.all([]).then(() => entry);
    },
    async invokeTool(invocation) {
      const result = await mission.bindings.invoke(
        invocation.toolName,
        invocation.input,
        {
          effectKey: invocation.effectKey,
          signal: new AbortController().signal,
        },
      );
      log.push({
        name: invocation.toolName,
        kind: result.outcome.kind,
        effectKey: invocation.effectKey,
        outcome: result.outcome,
      });
      return result.outcome;
    },
    now: () => Date.now(),
    isCancelled: () => false,
  };
  return { ports, log };
}

/**
 * A working harness over a seeded `opening` admission, after a foundation published as the
 * migrator (its body is not under test).
 */
export async function openOpening(
  fx: StoryPlayFixture,
  c: Client,
  options: { base?: Readonly<Record<string, string>> } = {},
): Promise<WorkingHarness & { foundationId: string }> {
  const seeded = await seedFoundation(fx, c);
  const opening = await seedNextAdmission(fx, seeded.storyId);
  const h = await openWorking(fx, {
    story: { ...opening, owner: seeded.owner },
    ...(options.base === undefined ? {} : { base: options.base }),
  });
  return Object.assign(h, { foundationId: seeded.foundationId });
}
