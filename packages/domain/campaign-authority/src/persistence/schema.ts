import { user } from '@offscreen/identity-persistence/auth';
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  type AnyPgColumn,
  type PgTableExtraConfigValue,
  pgTable,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import {
  BYTE_LIMITS,
  CAMPAIGN_PROFILE,
  HELD_REASONS,
  INT31_MAX,
  MAX_SEQUENCE,
  OBSTRUCTIONS,
  OPERATION_KINDS,
  OPERATION_PHASES,
  REJECTED_REASONS,
  UNCERTAIN_REASONS,
  bothOrNeither,
  bytesBetween,
  cText,
  digestHex,
  intBetween,
  intBetweenOrNull,
  oneOf,
  presentIff,
  textDigestPair,
  timestampColumn,
  uuidColumn,
  uuidV4,
  uuidV4OrNull,
} from './columns.js';

// Dual-package drizzle Column type hazard: identity-persistence emits CJS-typed declarations while
// campaign-authority is ESM. Type-only cast; runtime FK target (user.id), names and actions unchanged.
const ownerUserId = user.id as unknown as AnyPgColumn;

const quoted = (values: readonly string[]) => values.map((v) => `'${v}'`).join(', ');

export const narrativeOperation = pgTable(
  'narrative_operation',
  {
    id: uuidColumn('id').primaryKey(),
    ownerId: cText('owner_id').notNull(),
    clientKey: uuidColumn('client_key').notNull(),
    kind: cText('kind').notNull(),
    reservedCampaignId: uuidColumn('reserved_campaign_id').notNull(),
    campaignId: uuidColumn('campaign_id'),
    missionId: uuidColumn('mission_id').notNull(),
    reservedSceneId: uuidColumn('reserved_scene_id').notNull(),
    baseSequence: integer('base_sequence').notNull(),
    baseSceneId: uuidColumn('base_scene_id'),
    baseOfferId: uuidColumn('base_offer_id'),
    selectedChoiceId: uuidColumn('selected_choice_id'),
    requestCanonical: cText('request_canonical').notNull(),
    requestSha: cText('request_sha').notNull(),
    setupCanonical: cText('setup_canonical').notNull(),
    setupSha: cText('setup_sha').notNull(),
    captureCanonical: cText('capture_canonical'),
    captureSha: cText('capture_sha'),
    permissionEpoch: integer('permission_epoch').notNull(),
    phase: cText('phase').notNull(),
    obstruction: cText('obstruction'),
    reason: cText('reason'),
    version: integer('version').notNull(),
    lastMarkCanonical: cText('last_mark_canonical'),
    lastMarkSha: cText('last_mark_sha'),
    resultCanonical: cText('result_canonical'),
    resultSha: cText('result_sha'),
    publishedSceneId: uuidColumn('published_scene_id'),
    publishedSequence: integer('published_sequence'),
    createdAt: timestampColumn('created_at').notNull(),
    updatedAt: timestampColumn('updated_at').notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    // Targets referenced by dependent foreign keys.
    foreignKey({ name: 'narrative_operation_owner_fk', columns: [t.ownerId], foreignColumns: [ownerUserId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    unique('narrative_operation_owner_key_uq').on(t.ownerId, t.clientKey),
    unique('narrative_operation_mission_uq').on(t.missionId),
    unique('narrative_operation_reserved_scene_uq').on(t.reservedSceneId),
    unique('narrative_operation_owner_id_uq').on(t.ownerId, t.id),
    unique('narrative_operation_campaign_id_uq').on(t.campaignId, t.id),
    unique('narrative_operation_campaign_base_uq').on(t.campaignId, t.baseSequence),
    // Opening reservation uniqueness and opening-only collection path.
    uniqueIndex('narrative_operation_opening_reserved_campaign_uq')
      .on(t.reservedCampaignId)
      .where(sql`${t.kind} = 'opening'`),
    index('narrative_operation_opening_collection_idx')
      .on(t.ownerId, t.createdAt.desc(), t.clientKey.desc())
      .where(sql`${t.kind} = 'opening'`),
    // Foreign keys: explicit names, callback-evaluated, never deferred.
    foreignKey({
      name: 'narrative_operation_owner_campaign_fk',
      columns: [t.ownerId, t.campaignId],
      foreignColumns: [narrativeCampaign.ownerId, narrativeCampaign.id],
    })
      .onDelete('no action')
      .onUpdate('no action'),
    foreignKey({
      name: 'narrative_operation_base_scene_fk',
      columns: [t.campaignId, t.baseSceneId, t.baseSequence],
      foreignColumns: [narrativeScene.campaignId, narrativeScene.id, narrativeScene.sequence],
    })
      .onDelete('no action')
      .onUpdate('no action'),
    foreignKey({
      name: 'narrative_operation_published_scene_fk',
      columns: [t.campaignId, t.publishedSceneId, t.publishedSequence],
      foreignColumns: [narrativeScene.campaignId, narrativeScene.id, narrativeScene.sequence],
    })
      .onDelete('no action')
      .onUpdate('no action'),
    // Domains. Every predicate is TRUE/FALSE for all inputs (explicit null branches).
    check('narrative_operation_owner_ck', bytesBetween(t.ownerId, BYTE_LIMITS.ownerId)),
    check(
      'narrative_operation_uuid_ck',
      sql`${uuidV4(t.id)} AND ${uuidV4(t.clientKey)} AND ${uuidV4(t.reservedCampaignId)} AND ${uuidV4(t.missionId)} AND ${uuidV4(t.reservedSceneId)} AND ${uuidV4OrNull(t.campaignId)} AND ${uuidV4OrNull(t.baseSceneId)} AND ${uuidV4OrNull(t.baseOfferId)} AND ${uuidV4OrNull(t.selectedChoiceId)} AND ${uuidV4OrNull(t.publishedSceneId)}`,
    ),
    check('narrative_operation_kind_ck', oneOf(t.kind, OPERATION_KINDS)),
    check('narrative_operation_phase_ck', oneOf(t.phase, OPERATION_PHASES)),
    check('narrative_operation_base_sequence_ck', intBetween(t.baseSequence, 0, MAX_SEQUENCE - 1)),
    check('narrative_operation_epoch_ck', intBetween(t.permissionEpoch, 1, INT31_MAX)),
    check('narrative_operation_version_ck', intBetween(t.version, 1, INT31_MAX)),
    check('narrative_operation_published_sequence_ck', intBetweenOrNull(t.publishedSequence, 1, MAX_SEQUENCE)),
    check(
      'narrative_operation_request_ck',
      sql`${bytesBetween(t.requestCanonical, BYTE_LIMITS.request)} AND ${digestHex(t.requestSha)}`,
    ),
    check(
      'narrative_operation_setup_ck',
      sql`${bytesBetween(t.setupCanonical, BYTE_LIMITS.setup)} AND ${digestHex(t.setupSha)}`,
    ),
    check('narrative_operation_capture_ck', textDigestPair(t.captureCanonical, t.captureSha, BYTE_LIMITS.capture)),
    check('narrative_operation_mark_ck', textDigestPair(t.lastMarkCanonical, t.lastMarkSha, BYTE_LIMITS.mark)),
    check('narrative_operation_result_ck', textDigestPair(t.resultCanonical, t.resultSha, BYTE_LIMITS.result)),
    check(
      'narrative_operation_published_pair_ck',
      bothOrNeither(t.publishedSceneId, t.publishedSequence),
    ),
    // Kind/base shape: opening has base 0 and no base refs; decision is associated with all base refs.
    check(
      'narrative_operation_kind_base_ck',
      sql`(${t.kind} = 'opening' AND ${t.baseSequence} = 0 AND ${t.baseSceneId} IS NULL AND ${t.baseOfferId} IS NULL AND ${t.selectedChoiceId} IS NULL) OR (${t.kind} = 'decision' AND ${t.campaignId} IS NOT NULL AND ${t.baseSequence} >= 1 AND ${t.baseSceneId} IS NOT NULL AND ${t.baseOfferId} IS NOT NULL AND ${t.selectedChoiceId} IS NOT NULL)`,
    ),
    // Association, capture and phase: unassociated only opening-preparing/pre-admission rejected.
    check(
      'narrative_operation_association_ck',
      sql`(${t.campaignId} IS NULL AND ${t.captureCanonical} IS NULL AND ${t.kind} = 'opening' AND ${t.phase} IN ('opening-preparing', 'rejected')) OR (${t.campaignId} IS NOT NULL AND ${t.captureCanonical} IS NOT NULL AND ${t.campaignId} = ${t.reservedCampaignId} AND ${t.phase} <> 'opening-preparing')`,
    ),
    // Result: absent before result-ready, required in result-ready/published, retained-or-absent in rejected.
    check(
      'narrative_operation_result_phase_ck',
      sql`(${t.phase} IN ('opening-preparing', 'admitted', 'running') AND ${t.resultCanonical} IS NULL) OR (${t.phase} IN ('result-ready', 'published') AND ${t.resultCanonical} IS NOT NULL) OR (${t.phase} = 'rejected')`,
    ),
    // Published tuple present iff published; sequence = base + 1; scene = reserved scene.
    check('narrative_operation_published_phase_ck', presentIff(t.publishedSceneId, sql`${t.phase} = 'published'`)),
    check(
      'narrative_operation_published_binding_ck',
      sql`(${t.phase} <> 'published') OR (${t.publishedSequence} IS NOT NULL AND ${t.publishedSceneId} IS NOT NULL AND ${t.publishedSequence} = ${t.baseSequence} + 1 AND ${t.publishedSceneId} = ${t.reservedSceneId})`,
    ),
    // Obstruction only nonterminal; reason iff obstruction or rejected; finite enum pairing.
    check(
      'narrative_operation_obstruction_ck',
      sql`(${t.obstruction} IS NULL AND ${t.reason} IS NULL AND ${t.phase} <> 'rejected') OR (${t.obstruction} IS NOT NULL AND ${t.phase} NOT IN ('published', 'rejected') AND ${t.reason} IS NOT NULL AND ((${t.obstruction} = 'held' AND ${t.reason} IN (${sql.raw(quoted(HELD_REASONS))})) OR (${t.obstruction} = 'uncertain' AND ${t.reason} IN (${sql.raw(quoted(UNCERTAIN_REASONS))})))) OR (${t.obstruction} IS NULL AND ${t.phase} = 'rejected' AND ${t.reason} IS NOT NULL AND ${t.reason} IN (${sql.raw(quoted(REJECTED_REASONS))}))`,
    ),
    check('narrative_operation_obstruction_enum_ck', sql`(${t.obstruction} IS NULL) OR (${t.obstruction} IN (${sql.raw(quoted(OBSTRUCTIONS))}))`),
  ],
);

export const narrativeCampaign = pgTable(
  'narrative_campaign',
  {
    id: uuidColumn('id').primaryKey(),
    ownerId: cText('owner_id').notNull(),
    openingOperationId: uuidColumn('opening_operation_id').notNull(),
    profile: cText('profile').notNull(),
    headSceneId: uuidColumn('head_scene_id'),
    headSequence: integer('head_sequence'),
    activeOperationId: uuidColumn('active_operation_id'),
    viewVersion: integer('view_version').notNull(),
    createdAt: timestampColumn('created_at').notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    foreignKey({ name: 'narrative_campaign_owner_fk', columns: [t.ownerId], foreignColumns: [ownerUserId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    unique('narrative_campaign_owner_id_uq').on(t.ownerId, t.id),
    unique('narrative_campaign_opening_operation_uq').on(t.openingOperationId),
    index('narrative_campaign_owner_created_idx').on(t.ownerId, t.createdAt.desc(), t.id.desc()),
    foreignKey({
      name: 'narrative_campaign_opening_operation_fk',
      columns: [t.ownerId, t.openingOperationId],
      foreignColumns: [narrativeOperation.ownerId, narrativeOperation.id],
    })
      .onDelete('no action')
      .onUpdate('no action'),
    foreignKey({
      name: 'narrative_campaign_active_operation_fk',
      columns: [t.id, t.activeOperationId],
      foreignColumns: [narrativeOperation.campaignId, narrativeOperation.id],
    })
      .onDelete('no action')
      .onUpdate('no action'),
    foreignKey({
      name: 'narrative_campaign_head_scene_fk',
      columns: [t.id, t.headSceneId, t.headSequence],
      foreignColumns: [narrativeScene.campaignId, narrativeScene.id, narrativeScene.sequence],
    })
      .onDelete('no action')
      .onUpdate('no action'),
    check('narrative_campaign_owner_ck', bytesBetween(t.ownerId, BYTE_LIMITS.ownerId)),
    check(
      'narrative_campaign_uuid_ck',
      sql`${uuidV4(t.id)} AND ${uuidV4(t.openingOperationId)} AND ${uuidV4OrNull(t.headSceneId)} AND ${uuidV4OrNull(t.activeOperationId)}`,
    ),
    check('narrative_campaign_profile_ck', sql`${t.profile} = ${sql.raw(`'${CAMPAIGN_PROFILE}'`)}`),
    check('narrative_campaign_head_pair_ck', bothOrNeither(t.headSceneId, t.headSequence)),
    check('narrative_campaign_head_sequence_ck', intBetweenOrNull(t.headSequence, 1, MAX_SEQUENCE)),
    check('narrative_campaign_view_version_ck', intBetween(t.viewVersion, 1, INT31_MAX)),
  ],
);

export const narrativeScene = pgTable(
  'narrative_scene',
  {
    id: uuidColumn('id').primaryKey(),
    campaignId: uuidColumn('campaign_id').notNull(),
    sequence: integer('sequence').notNull(),
    operationId: uuidColumn('operation_id').notNull(),
    parentSceneId: uuidColumn('parent_scene_id'),
    postViewCanonical: cText('post_view_canonical').notNull(),
    postViewSha: cText('post_view_sha').notNull(),
    passageCanonical: cText('passage_canonical').notNull(),
    passageSha: cText('passage_sha').notNull(),
    adoptionCanonical: cText('adoption_canonical').notNull(),
    adoptionSha: cText('adoption_sha').notNull(),
    offerId: uuidColumn('offer_id').notNull(),
    offerCanonical: cText('offer_canonical').notNull(),
    offerSha: cText('offer_sha').notNull(),
    title: cText('title').notNull(),
    createdAt: timestampColumn('created_at').notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    unique('narrative_scene_campaign_id_uq').on(t.campaignId, t.id),
    unique('narrative_scene_campaign_sequence_uq').on(t.campaignId, t.sequence),
    unique('narrative_scene_campaign_id_sequence_uq').on(t.campaignId, t.id, t.sequence),
    unique('narrative_scene_operation_uq').on(t.operationId),
    unique('narrative_scene_offer_uq').on(t.offerId),
    foreignKey({
      name: 'narrative_scene_operation_fk',
      columns: [t.campaignId, t.operationId],
      foreignColumns: [narrativeOperation.campaignId, narrativeOperation.id],
    })
      .onDelete('no action')
      .onUpdate('no action'),
    foreignKey({
      name: 'narrative_scene_parent_fk',
      columns: [t.campaignId, t.parentSceneId],
      foreignColumns: [t.campaignId, t.id],
    })
      .onDelete('no action')
      .onUpdate('no action'),
    check(
      'narrative_scene_uuid_ck',
      sql`${uuidV4(t.id)} AND ${uuidV4(t.campaignId)} AND ${uuidV4(t.operationId)} AND ${uuidV4(t.offerId)} AND ${uuidV4OrNull(t.parentSceneId)}`,
    ),
    check('narrative_scene_sequence_ck', intBetween(t.sequence, 1, MAX_SEQUENCE)),
    // Parent null iff sequence 1 (explicit branches).
    check(
      'narrative_scene_parent_ck',
      sql`(${t.sequence} = 1 AND ${t.parentSceneId} IS NULL) OR (${t.sequence} > 1 AND ${t.parentSceneId} IS NOT NULL)`,
    ),
    check('narrative_scene_title_ck', bytesBetween(t.title, BYTE_LIMITS.title)),
    check(
      'narrative_scene_post_view_ck',
      sql`${bytesBetween(t.postViewCanonical, BYTE_LIMITS.postView)} AND ${digestHex(t.postViewSha)}`,
    ),
    check(
      'narrative_scene_passage_ck',
      sql`${bytesBetween(t.passageCanonical, BYTE_LIMITS.passage)} AND ${digestHex(t.passageSha)}`,
    ),
    check(
      'narrative_scene_adoption_ck',
      sql`${bytesBetween(t.adoptionCanonical, BYTE_LIMITS.adoption)} AND ${digestHex(t.adoptionSha)}`,
    ),
    check(
      'narrative_scene_offer_ck',
      sql`${bytesBetween(t.offerCanonical, BYTE_LIMITS.offer)} AND ${digestHex(t.offerSha)}`,
    ),
  ],
);
