import { sql } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import type {
  AdoptionRef,
  KnowledgeView,
  MissionScope,
  PreparedRef,
  ResultRef,
  ScopedRevision,
  SourceHandle,
  UUID,
} from '@offscreen/library/contracts';
import type { AuthorityPort, EligibleBinding } from '@offscreen/library/server';
import { LibraryError, type createLibraryService } from '@offscreen/library/server';
import {
  loadFixtureOperationForUpdate,
  lockFixtureAllocationGate,
  lockFixtureOwnerForShare,
  assertFixtureUpdateFits,
} from './admission.js';
import { assertFixtureRowFits } from './row-accounting.js';
import { canonicalKnowledgeViewText } from './canonical.js';
import { assertSceneReplayExact } from './lifecycle-checks.js';

type SqlRow = Record<string, unknown>;
type FixtureLibraryService = ReturnType<typeof createLibraryService>;
type AdoptionResult = Readonly<{
  view: KnowledgeView;
  passage: ScopedRevision;
  receipt: AdoptionRef;
}>;

function fail(code: 'not-found' | 'conflict' | 'not-eligible' | 'corrupt'): never {
  throw new LibraryError(code);
}

async function queryOne(tx: Transaction, statement: ReturnType<typeof sql>): Promise<SqlRow | null> {
  const result = await tx.execute(statement as never);
  const rows = result.rows as SqlRow[];
  return rows[0] ?? null;
}

function storyAttachmentId(binding: EligibleBinding): UUID {
  if (binding.reservation.base.kind === 'opening') {
    return binding.reservation.base.storyAttachmentId;
  }
  fail('not-eligible');
}

export type PublishFixtureCallerInput = Readonly<{
  scope: MissionScope;
  result: ResultRef;
  prepared: PreparedRef;
  /** Composed authority (carries the trusted actor); never constructed from scope. */
  authority: AuthorityPort;
}>;

export type PublishFixtureCallerHooks = Readonly<{
  afterAdoptPrepared?: () => void | Promise<void>;
}>;

export const FIXTURE_PUBLICATION_ROLLBACK_FAULT = new Error(
  'fixture caller publication rollback after adopt',
);

export async function publishFixtureCaller(
  tx: Transaction,
  service: FixtureLibraryService,
  input: PublishFixtureCallerInput,
  hooks?: PublishFixtureCallerHooks,
): Promise<AdoptionResult> {
  const authority = input.authority;
  await lockFixtureAllocationGate(tx);
  await lockFixtureOwnerForShare(tx, input.scope.ownerId);
  const campaign = await queryOne(
    tx,
    sql`SELECT id, owner_id, genesis_view, current_view, published_scene_id, active_operation_id
        FROM fixture_campaign
        WHERE id = ${input.scope.campaignId} AND owner_id = ${input.scope.ownerId}
        FOR UPDATE`,
  );
  if (campaign === null) {
    fail('not-found');
  }
  const operation = await loadFixtureOperationForUpdate(tx, input.scope.operationId);
  if (
    operation.ownerId !== input.scope.ownerId ||
    operation.campaignId !== input.scope.campaignId ||
    operation.id !== input.scope.operationId
  ) {
    fail('not-found');
  }
  if (operation.phase === 'published') {
    // Exact committed retry: historical receipt path only; never a second adoption.
    const scene = await queryOne(
      tx,
      sql`SELECT result_ref, result_digest, prepared_ref, prepared_digest FROM fixture_scene
          WHERE operation_id = ${operation.id} AND id = ${operation.sceneId}`,
    );
    if (scene === null) {
      fail('corrupt');
    }
    assertSceneReplayExact(
      {
        resultRef: String(scene.result_ref),
        resultDigest: String(scene.result_digest),
        preparedRef: String(scene.prepared_ref),
        preparedDigest: String(scene.prepared_digest),
      },
      {
        resultId: input.result.id,
        resultDigest: input.result.digest,
        preparedId: input.prepared.id,
        preparedDigest: input.prepared.digest,
      },
    );
    return readFixtureHistoricalAdoption(service, {
      scope: input.scope,
      result: input.result,
      prepared: input.prepared,
    });
  }
  if (campaign.active_operation_id !== operation.id) {
    fail('not-eligible');
  }
  if (operation.phase !== 'result-ready') {
    fail('not-eligible');
  }

  const provisional = await authority.checkResult(tx, input.scope, input.result);
  const binding = await authority.lockEligible(tx, {
    scope: input.scope,
    expectedView: provisional.view,
    action: 'adopt',
  });

  const adoption = await service.publication.adoptPrepared(
    tx,
    { scope: input.scope, result: input.result },
    input.prepared,
  );

  await hooks?.afterAdoptPrepared?.();

  const adoptionRow = await queryOne(
    tx,
    sql`SELECT passage_member_version_id
        FROM library_adoption
        WHERE receipt_id = ${adoption.receipt.id}
          AND receipt_digest = ${adoption.receipt.digest}`,
  );
  if (adoptionRow === null) {
    fail('not-found');
  }
  const memberVersionId = adoptionRow.passage_member_version_id as UUID;

  const passageHandle: SourceHandle = {
    view: adoption.view,
    attachmentId: storyAttachmentId(binding),
    memberVersionId,
  };

  const sequenceRow = await queryOne(
    tx,
    sql`SELECT COALESCE(MAX(sequence), -1)::int AS next FROM fixture_scene WHERE campaign_id = ${operation.campaignId}`,
  );
  const sequence = Number(sequenceRow?.next ?? -1) + 1;

  const passageHandleCanonical = JSON.stringify({
    handle: passageHandle,
    passage: adoption.passage,
  });
  const adoptionRefsCanonical = JSON.stringify(adoption.receipt);
  const postViewCanonical = canonicalKnowledgeViewText(adoption.view);

  assertFixtureRowFits('fixture_scene', {
    id: operation.sceneId,
    campaignId: operation.campaignId,
    ownerId: operation.ownerId,
    operationId: operation.id,
    sequence,
    postView: postViewCanonical,
    resultRef: input.result.id,
    resultDigest: input.result.digest,
    preparedRef: input.prepared.id,
    preparedDigest: input.prepared.digest,
    passageHandle: passageHandleCanonical,
    adoptionRefs: adoptionRefsCanonical,
  });
  await tx.execute(
    sql`INSERT INTO fixture_scene (
          id, campaign_id, owner_id, operation_id, sequence,
          post_view, result_ref, result_digest, prepared_ref, prepared_digest, passage_handle, adoption_refs
        ) VALUES (
          ${operation.sceneId},
          ${operation.campaignId},
          ${operation.ownerId},
          ${operation.id},
          ${sequence},
          ${postViewCanonical},
          ${input.result.id},
          ${input.result.digest},
          ${input.prepared.id},
          ${input.prepared.digest},
          ${passageHandleCanonical},
          ${adoptionRefsCanonical}
        )` as never,
  );

  await assertFixtureUpdateFits(
    tx,
    'fixture_campaign',
    { id: operation.campaignId, ownerId: operation.ownerId },
    { currentView: postViewCanonical, publishedSceneId: operation.sceneId, activeOperationId: null },
  );
  await tx.execute(
    sql`UPDATE fixture_campaign
        SET current_view = ${postViewCanonical},
            published_scene_id = ${operation.sceneId},
            active_operation_id = NULL
        WHERE id = ${operation.campaignId} AND owner_id = ${operation.ownerId}` as never,
  );

  await assertFixtureUpdateFits(tx, 'fixture_operation', { id: operation.id }, { phase: 'published' });
  await tx.execute(
    sql`UPDATE fixture_operation
        SET phase = 'published'
        WHERE id = ${operation.id} AND phase = 'result-ready'` as never,
  );

  return adoption;
}

export async function readFixtureHistoricalAdoption(
  service: FixtureLibraryService,
  input: Readonly<{
    scope: MissionScope;
    result: ResultRef;
    prepared: PreparedRef;
  }>,
): Promise<AdoptionResult> {
  return service.publication.readAdoption(input);
}