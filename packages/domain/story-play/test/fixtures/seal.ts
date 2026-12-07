// Helpers for the seal and writer-composition native suite (WVW-08 T06b part 2). Raw SQL only for
// setup no source function performs (publications, retained drafts, fault injection).
import { createHash, randomUUID } from 'node:crypto';
import type { TurnPorts } from '@offscreen/agents/turn';
import { readDocument } from '@offscreen/document-collections';
import type { Invocation, Observation } from '../../src/effects/effects.js';
import { createFence } from '../../src/attempts/fence.js';
import type { Proposal } from '../../src/writer/proposal.js';
import type { WriterPurpose } from '../../src/writer/policy.js';
import type { SealContext } from '../../src/writer/seal.js';
import type { WriterMission } from '../../src/writer/compose.js';
import { admit, alice, key } from './rows.js';
import { insertPublication, seedFoundation } from './publication.js';
import type { Client } from 'pg';
import type { Tx } from '@offscreen/db';
import type { StoryPlayFixture } from './postgres.js';
import {
  identityOf,
  openWorking,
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
  const key = effectKey ?? `seal-${probes}-${randomUUID().slice(0, 6)}`;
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
  passage: { kind: 'direct'; text: string } | { kind: 'selected-file'; path: string },
  extra: Extra = {},
): Proposal {
  return {
    passage,
    changes: [],
    privateRetain: [],
    releaseDrafts: [],
    offeredIntentions: intentions,
    ...extra,
  } as unknown as Proposal;
}

/** An initialization proposal (no passage, no intentions). */
export function initProposal(extra: Extra = {}): Proposal {
  return {
    changes: [],
    privateRetain: [],
    releaseDrafts: [],
    ...extra,
  } as unknown as Proposal;
}

/** The attempt's seal-relevant row. */
export async function attemptRow(
  h: WorkingHarness,
): Promise<{
  status: string;
  sealed_digest: string | null;
  sealed_proposal: Record<string, unknown> | null;
}> {
  return withMigrator(
    h.fx,
    async (c) =>
      (
        await c.query(
          'select status, sealed_digest, sealed_proposal from story_play_attempt where id = $1',
          [h.attemptId],
        )
      ).rows[0],
  );
}

/** Seal receipts and effect rows of the attempt. */
export async function sealFacts(
  h: WorkingHarness,
  effectKey: string,
): Promise<{ receipts: number; effectStatus: string | undefined }> {
  return withMigrator(h.fx, async (c) => {
    const r = await c.query(
      `select count(*)::int as n from working_receipt where working_set_id = $1 and effect_key = $2`,
      [h.setId, effectKey],
    );
    const e = await c.query(
      `select status from story_play_tool_effect where attempt_id = $1 and effect_key = $2`,
      [h.attemptId, effectKey],
    );
    return { receipts: r.rows[0].n, effectStatus: e.rows[0]?.status };
  });
}

export async function contentRowCount(
  h: WorkingHarness,
  text: string,
): Promise<number> {
  return withMigrator(
    h.fx,
    async (c) =>
      (
        await c.query(
          'select count(*)::int as n from story_play_content where story_id = $1 and digest = $2',
          [h.storyId, digest(text)],
        )
      ).rows[0].n,
  );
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
    const id = publicationId ?? await insertPublication(c, {
      storyId: h.storyId,
      admissionId: h.admissionId,
      attemptId: h.attemptId,
      sequence: 1,
      kind: 'foundation',
    });
    for (const d of documents)
      await c.query(
        `insert into story_publication_document (publication_id, document_id, version_id, role) values ($1, $2, $3, $4)`,
        [id, d.documentId, randomUUID(), d.role],
      );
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
  const d = await insertContentRow(h, storyId, `draft-body-${storyId}-${byteLength}`, byteLength);
  const ids: string[] = [];
  await withMigrator(h.fx, async (c) => {
    for (let i = 0; i < count; i += 1) {
      const id = randomUUID();
      ids.push(id);
      await c.query(
        `insert into story_retained_draft (id, story_id, path, content_digest, created_at_sequence) values ($1, $2, $3, $4, 1)`,
        [id, storyId, paths?.[i] ?? `draft-${i}.md`, d],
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
      if (documentId === undefined) throw new Error(`no base document ${wanted}`);
      const r = await readDocument(tx, h.owner, {
        ref: { collectionId: h.base.collectionId, edition: h.base.edition },
        documentId,
      });
      if (r.kind !== 'ok') throw new Error(`base read: ${r.kind}`);
      return r.text;
    },
  };
}

export const toolCall = (
  id: string,
  toolName: string,
  input: Record<string, unknown>,
) => ({ toolCallId: id, toolName, input });

export const proposals = (...calls: ReturnType<typeof toolCall>[]) => ({
  kind: 'proposals' as const,
  calls,
  responseMessages: [
    {
      role: 'assistant' as const,
      content: calls.map((c) => ({
        type: 'tool-call' as const,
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
  const log: { name: string; kind: string; effectKey: string; outcome: unknown }[] = [];
  let step = 0;
  const ports: TurnPorts = {
    async generateStep() {
      const entry = generate[step++];
      if (entry === undefined) throw new Error('unscripted generateStep');
      return entry as never;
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
 * A working harness over a real `opening` admission: the foundation is published as the migrator
 * (its body is not under test) and an opening-start is admitted through the real operation.
 */
export async function openOpening(
  fx: StoryPlayFixture,
  c: Client,
  options: { base?: Readonly<Record<string, string>> } = {},
): Promise<WorkingHarness & { foundationId: string }> {
  const seeded = await seedFoundation(fx, c);
  const r = await admit(fx.runtime, {
    kind: 'opening-start',
    actor: alice,
    commandKey: key(),
    storyId: seeded.storyId,
    terms: {},
    texts: {},
  } as never);
  if (r.kind !== 'admitted') throw new Error(`opening-start: ${JSON.stringify(r)}`);
  const h = await openWorking(fx, {
    launched: { ...r, storyId: seeded.storyId, owner: alice } as never,
    ...(options.base === undefined ? {} : { base: options.base }),
  });
  return Object.assign(h, { foundationId: seeded.foundationId });
}
