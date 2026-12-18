// WVW-09 T01: the scripted writer model, the no-egress guard and the attempt/publication harness.
//
// The model acts only through `runWriterTurn` and the real bindings; it never touches the
// database. Database access in this file is limited to fixtures (starting an attempt: executor and
// working set, which no source operation performs yet), concurrent-write injection and the
// deliberate constraint-violation helpers.
//
// Publication and archive reads are imported here and only here. The scenario file reaches
// them through this module, not through a package export.
import { createHash, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { SkillSource } from '@mastra/core/workspace';
import type {
  ProposedCall,
  StepObservation,
  TurnPorts,
  ToolOutcome,
} from '@offscreen/agents/turn';
import {
  readDocumentAt,
  commitManagedEdition,
  prepareManagedEdition,
} from '@offscreen/document-collections';
import { createProfile } from '@offscreen/storyteller';
import {
  composeWriterMission,
  type WriterAttemptIdentity,
} from '../../src/legacy/writing/compose-mission.js';
import type {
  WriterContext,
  AtHandEntry,
} from '../../src/legacy/writing/context.js';
import type { WriterMission } from '../../src/legacy/writing/compose.js';
import { runWriterTurn } from '../../src/legacy/writing/run.js';
import type { Db, Tx } from '@offscreen/db';
import { createFence } from '../../src/legacy/writing/attempts/fence.js';
import { createReadFence } from '../../src/legacy/writing/attempts/read-fence.js';
import { workingFilesystem } from '../../src/legacy/workspace/filesystem.js';
import type { StoryPlayFixture } from './postgres.js';
import { withMigrator, type SeededStory } from './rows.js';

import { submitProposalOperation } from '../../src/legacy/writing/tools/submit.js';
import {
  preparePublication,
  type PreparedPublication,
} from '../../src/legacy/publication/prepare.js';
import { publishGenerated } from '../../src/legacy/publication/publish-attempt.js';
import { commitPreparedOpening } from '../../src/legacy/publication/prepared-opening.js';
import {
  readArchiveDocument,
  readArchiveDocuments,
  readDocumentHistory,
} from '../../src/legacy/reads/archive.js';

export {
  preparePublication,
  commitPreparedOpening,
  readArchiveDocument,
  readArchiveDocuments,
  readDocumentHistory,
};
export { runWriterTurn };

// ---- no egress ---------------------------------------------------------------------------
let fetchCalls: string[] = [];
const realFetch = globalThis.fetch;

function fetchTarget(input: unknown): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  if (
    typeof input === 'object' &&
    input !== null &&
    'url' in input &&
    typeof input.url === 'string'
  ) {
    return input.url;
  }
  return JSON.stringify(input);
}

/** Any provider or network call from a step trips this guard; assert `egressCalls()` is empty in `afterEach`. */
export function installFetchGuard(): void {
  fetchCalls = [];
  globalThis.fetch = (input: unknown) => {
    const target = fetchTarget(input);
    fetchCalls.push(target);
    throw new Error(`egress attempted: ${target}`);
  };
}
export function removeFetchGuard(): void {
  globalThis.fetch = realFetch;
}
export const egressCalls = (): readonly string[] => fetchCalls;

// ---- scripted model ----------------------------------------------------------------------
export interface ToolResult {
  readonly name: string;
  readonly effectKey: string;
  readonly input: unknown;
  readonly outcome: ToolOutcome;
}
export type Step = (prior: readonly ToolResult[]) => StepObservation;

export const call = (
  id: string,
  toolName: string,
  input: ProposedCall['input'] = {},
): ProposedCall => ({
  toolCallId: id,
  toolName,
  input,
});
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

export interface ScriptRun {
  readonly outcome: Awaited<ReturnType<typeof runWriterTurn>>;
  readonly results: readonly ToolResult[];
  /** The number of `generateStep` calls (the termination case). */
  readonly generateCalls: number;
}

/** `generateStep` returns the next fixed batch; it reads earlier results only to pick the scripted branch. */
export async function runScripted(
  mission: WriterMission,
  steps: readonly Step[],
  hooks: {
    beforeInvoke?: (name: string, ordinal: number) => Promise<void>;
  } = {},
): Promise<ScriptRun> {
  const results: ToolResult[] = [];
  let generateCalls = 0;
  const ports: TurnPorts = {
    generateStep() {
      const step = steps[generateCalls++];
      if (step === undefined) {
        throw new Error('unscripted generateStep');
      }
      return Promise.all([]).then(() => step(results));
    },
    async invokeTool(c) {
      await hooks.beforeInvoke?.(c.toolName, c.ordinal);
      const r = await mission.bindings.invoke(c.toolName, c.input, {
        effectKey: c.effectKey,
        signal: new AbortController().signal,
      });
      results.push({
        name: c.toolName,
        effectKey: c.effectKey,
        input: c.input,
        outcome: r.outcome,
      });
      return r.outcome;
    },
    now: () => Date.now(),
    isCancelled: () => false,
  };
  const outcome = await runWriterTurn(ports, mission, {
    turnId: `u-${randomUUID()}`,
    deadlineAt: Date.now() + 120_000,
  });
  return { outcome, results, generateCalls };
}

export const lastOutcome = (
  results: readonly ToolResult[],
  name: string,
): ToolOutcome | undefined => results.findLast((r) => r.name === name)?.outcome;

// ---- fixtures: profile with a skill, attempt start ---------------------------------------
export async function profileWithSkills(
  db: Db,
  owner: string,
  skillVersionIds: readonly string[],
  key: string,
): Promise<{ profileId: string; revisionId: string }> {
  const r = await createProfile(db, {
    actorId: owner,
    requestKey: key,
    content: {
      name: 'Dry wit',
      description: 'Joint qualification profile',
      body: 'Narrate plainly.',
      presentation: {},
      skillVersionIds: [...skillVersionIds],
    },
  });
  if (r.status !== 'applied' || r.revisionId === null) {
    throw new Error(`profile refused: ${JSON.stringify(r)}`);
  }
  return { profileId: r.profileId, revisionId: r.revisionId };
}

export interface StartedAttempt {
  readonly attemptId: string;
  readonly executorRef: string;
  readonly storyId: string;
  readonly userId: string;
  readonly setId: string;
  readonly collectionId: string;
  readonly baseEdition: number;
}

/**
 * No source operation starts an attempt yet (a later Change owns start): the migrator records the
 * executor and opens one working set over the story's managed collection at its latest edition.
 */
export async function startAttempt(
  fx: StoryPlayFixture,
  launched: {
    storyId: string;
    attemptId: string | null;
    owner?: { userId: string };
  },
  userId = launched.owner?.userId ?? 'alice',
): Promise<StartedAttempt> {
  if (launched.attemptId === null) {
    throw new Error('no attempt to start');
  }
  const attemptId = launched.attemptId;
  const executorRef = `exec-${randomUUID()}`;
  const setId = randomUUID();
  const base = await withMigrator(fx, async (c) => {
    const storyRow = await c.query<{ cid: string; edition: number }>(
      `select s.managed_collection_id as cid,
              (select max(edition) from collection_edition e where e.collection_id = s.managed_collection_id)::int as edition
         from story s where s.id = $1`,
      [launched.storyId],
    );
    const row = storyRow.rows[0];
    if (row === undefined) {
      throw new Error(`no story ${launched.storyId}`);
    }
    await c.query(
      'update story_play_attempt set executor_ref = $2 where id = $1',
      [attemptId, executorRef],
    );
    await c.query(
      'insert into working_set (id, attempt_id, collection_id, base_edition) values ($1, $2, $3, $4)',
      [setId, attemptId, row.cid, row.edition],
    );
    return row;
  });
  return {
    attemptId,
    executorRef,
    storyId: launched.storyId,
    userId,
    setId,
    collectionId: base.cid,
    baseEdition: base.edition,
  };
}

export interface MissionOptions {
  readonly references?: WriterContext['references'];
  readonly skillSource?: SkillSource;
  readonly atHand?: readonly AtHandEntry[];
  readonly missionContext?: string;
}

/** The `submit_proposal` operation over the real seal, bound to one attempt identity. */
const sealFor = (
  db: Db,
  started: StartedAttempt,
  purpose: WriterAttemptIdentity['purpose'],
) =>
  submitProposalOperation({
    db,
    storyId: started.storyId,
    attemptId: started.attemptId,
    setId: started.setId,
    purpose,
    baseEdition: started.baseEdition,
    fence: createFence({
      storyId: started.storyId,
      userId: started.userId,
      attemptId: started.attemptId,
      executorRef: started.executorRef,
    }),
    // Far enough ahead that the suites never reach it.
    deadline: new Date(Date.now() + 60 * 60_000),
  });

export async function composeFor(
  db: Db,
  started: StartedAttempt,
  options: MissionOptions = {},
): Promise<WriterMission> {
  return composeWriterMission(
    db,
    { attemptId: started.attemptId, executorRef: started.executorRef },
    {
      loadContext: (_db, identity) =>
        Promise.resolve({
          userId: started.userId,
          profileBody: 'Narrate plainly.',
          missionContext:
            options.missionContext ?? `The ${identity.purpose} mission.`,
          direction: 'Begin at dawn.',
          atHand: options.atHand ?? [],
          references: options.references ?? [],
          ...(options.skillSource === undefined
            ? {}
            : { skillSource: options.skillSource }),
        }),
      readBase: (tx, digest) => readBaseByDigest(tx, started, digest),
      seal: sealFor(db, started, await purposeOf(db, started.attemptId)),
    },
  );
}

async function purposeOf(
  db: Db,
  attemptId: string,
): Promise<WriterAttemptIdentity['purpose']> {
  const { rows } = await db.execute<{
    purpose: WriterAttemptIdentity['purpose'];
  }>(
    sql`select ad.purpose from story_play_admission ad
          join story_play_attempt a on a.admission_id = ad.id where a.id = ${attemptId}`,
  );
  const row = rows[0];
  if (row === undefined) {
    throw new Error(`no purpose for attempt ${attemptId}`);
  }
  return row.purpose;
}

/** A base document's body by body digest in the story's managed collection (the exact-version read). */
async function readBaseByDigest(
  tx: Tx,
  started: StartedAttempt,
  digest: string,
): Promise<string> {
  const { rows } = await tx.execute<{
    document_id: string;
    version_id: string;
  }>(
    sql`select document_id, version_id from collection_document_version
         where collection_id = ${started.collectionId} and body_sha256 = ${digest} limit 1`,
  );
  const row = rows[0];
  if (row === undefined) {
    throw new Error(`no base document ${digest}`);
  }
  const r = await readDocumentAt(tx, {
    ref: { collectionId: started.collectionId, edition: started.baseEdition },
    documentId: row.document_id,
    versionId: row.version_id,
    authorize: (authTx) => authTx.execute(sql`select 1`).then(() => undefined),
  });
  if (r.kind !== 'ok') {
    throw new Error(`base read: ${r.kind}`);
  }
  return r.text;
}

// ---- publication -------------------------------------------------------------------------
/** The story's managed collection, which `commitPreparedOpening` checks against the story root. */
export async function storyCollectionId(
  fx: StoryPlayFixture,
  storyId: string,
): Promise<string> {
  return withMigrator(fx, async (c) => {
    const result = await c.query<{ id: string }>(
      'select managed_collection_id as id from story where id = $1',
      [storyId],
    );
    const id = result.rows[0]?.id;
    if (typeof id !== 'string') {
      throw new Error(`no managed collection for ${storyId}`);
    }
    return id;
  });
}

/** The Step 5 caller's order: prepare outside the transaction from the sealed rows, then `publishGenerated` in one. */
export async function publishSealed(
  db: Db,
  started: StartedAttempt,
  prepared?: PreparedPublication,
) {
  const value =
    prepared ??
    (await preparePublication(db, {
      attemptId: started.attemptId,
      userId: started.userId,
    }));
  return db.transaction((tx) =>
    publishGenerated(tx, {
      attemptId: started.attemptId,
      executorRef: started.executorRef,
      prepared: value,
    }),
  );
}

export type { SeededStory };

// ---- concurrent-write injection ----------------------------------------------------------
/**
 * A competing write to the candidate mount through another filesystem (forces a stale CAS).
 * `path` is the tool path (`/story/...`); this filesystem is already the `/story` mount.
 */
export async function injectWrite(
  db: Db,
  started: StartedAttempt,
  path: string,
  text: string,
): Promise<void> {
  const logical = path.startsWith('/story/')
    ? path.slice('/story/'.length)
    : path.replace(/^\/+/, '');
  const identity = {
    storyId: started.storyId,
    userId: started.userId,
    attemptId: started.attemptId,
    executorRef: started.executorRef,
  };
  const effectKey = `inject-${randomUUID()}`;
  const intentSha256 = createHash('sha256').update(effectKey).digest('hex');
  const fs = workingFilesystem({
    db,
    storyId: started.storyId,
    setId: started.setId,
    area: 'candidate',
    fence: createFence(identity),
    readFence: createReadFence(identity),
    invocation: {
      effectKey,
      intentSha256,
      toolName: 'write_file',
      toolVersion: '1',
      observe: () => undefined,
    },
    readBase: (tx, digest) => readBaseByDigest(tx, started, digest),
  });
  await fs.writeFile(logical, text);
}

/** A competing managed edition on the story's collection (a fixture edition outside any publication). */
export async function competingEdition(
  db: Db,
  started: StartedAttempt,
  baseEdition: number,
): Promise<void> {
  const manager = {
    scopeId: `story:${started.storyId}`,
    actorId: started.userId,
  };
  const prepared = prepareManagedEdition(manager, {
    collectionId: started.collectionId,
    operationId: randomUUID(),
    baseEdition,
    changes: [
      {
        kind: 'create',
        path: `competing/${randomUUID()}.md`,
        title: 'Competing',
        mediaType: 'text/markdown',
        body: 'fixture edition',
      },
    ],
  });
  if (prepared.kind !== 'ok') {
    throw new Error('competing edition invalid');
  }
  await db.transaction(async (tx) => {
    const r = await commitManagedEdition(tx, manager, prepared.prepared);
    if (r.kind !== 'committed') {
      throw new Error(`competing edition: ${JSON.stringify(r)}`);
    }
  });
}
