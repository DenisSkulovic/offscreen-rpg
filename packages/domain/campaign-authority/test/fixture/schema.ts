/* TEST-ONLY fixture schema (D04-E1-07.T01). Never exported from the package, never in migrations
   or the registry. Paired with ./ddl.sql (same relations, constraint names and column order);
   installed only by the guarded native runner into disposable targets. */
import { narrativeOperation } from '@offscreen/campaign-authority/persistence';
import { user } from '@offscreen/identity-persistence/auth';
import { sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  foreignKey,
  integer,
  pgSchema,
  primaryKey,
  unique,
  uuid,
  type AnyPgColumn,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';

export const fixtureSchema = pgSchema('campaign_authority_fixture');

// Same dual-package Column type hazard as production schema.ts; type-only cast.
const ownerUserId = user.id as unknown as AnyPgColumn;
const opOwner = narrativeOperation.ownerId as unknown as AnyPgColumn;
const opId = narrativeOperation.id as unknown as AnyPgColumn;

const cText = customType<{ data: string }>({
  dataType() {
    return 'text COLLATE "C"';
  },
});

const KiB = 1024;
const INT31_MAX = 2147483647;
const DIGEST_RE = "'^[0-9a-f]{64}$'";
const lit = (values: readonly string[]): SQL => sql.raw(values.map((v) => `'${v}'`).join(', '));
const num = (n: number): SQL => sql.raw(String(n));

const v4 = (c: unknown): SQL =>
  sql`(substr((${c})::text, 15, 1) = '4' AND substr((${c})::text, 20, 1) IN ('8', '9', 'a', 'b'))`;
const v4OrNull = (c: unknown): SQL => sql`((${c} IS NULL) OR (${c} IS NOT NULL AND ${v4(c)}))`;
const bytes = (c: unknown, max: number): SQL => sql`(octet_length(${c}) BETWEEN 1 AND ${num(max)})`;
const digest = (c: unknown): SQL => sql`(${c} ~ ${sql.raw(DIGEST_RE)})`;
const intIn = (c: unknown, min: number, max: number): SQL => sql`(${c} BETWEEN ${num(min)} AND ${num(max)})`;
const oneOf = (c: unknown, values: readonly string[]): SQL => sql`(${c} IN (${lit(values)}))`;
const bothOrNeither = (a: unknown, b: unknown): SQL =>
  sql`((${a} IS NULL AND ${b} IS NULL) OR (${a} IS NOT NULL AND ${b} IS NOT NULL))`;
const pair = (text: unknown, sha: unknown, max: number): SQL =>
  sql`((${text} IS NULL AND ${sha} IS NULL) OR (${text} IS NOT NULL AND ${sha} IS NOT NULL AND ${bytes(text, max)} AND ${digest(sha)}))`;
/** Optional retained F: id + canonical + sha all null or all present and valid. */
const triple = (id: unknown, text: unknown, sha: unknown, max: number): SQL =>
  sql`((${id} IS NULL AND ${text} IS NULL AND ${sha} IS NULL) OR (${id} IS NOT NULL AND ${v4(id)} AND ${text} IS NOT NULL AND ${sha} IS NOT NULL AND ${bytes(text, max)} AND ${digest(sha)}))`;
const octetSum = (cols: readonly unknown[]): SQL =>
  sql.join(
    cols.map((c) => sql`coalesce(octet_length(${c}), 0)`),
    sql.raw(' + '),
  );

const ROLES = ['settings', 'premise', 'start', 'map', 'passage', 'fact'] as const;
const STAGE_STATES = ['open', 'sealed', 'adopted'] as const;
const EFFECT_STATES = ['none', 'reserved', 'dispatched', 'settled', 'closed-undispatched'] as const;
const EVENT_KINDS = [
  'bound',
  'completed',
  'authority-revoked',
  'capacity',
  'deadline',
  'preparation-unavailable',
  'execution-unavailable',
  'publication-unavailable',
  'effect-unsettled',
  'custody-conflict',
  'observation-unavailable',
  'terminal',
  'terminal-reconciled',
  'invalid-result',
  'unsupported-input',
  'authority-denied',
] as const;

/** Two fixed nullable recovery slots (CUSTODY 4.4), shared by fx_opening and fx_custody. */
const recoveryColumns = () => ({
  rec1PermitCanonical: cText('rec1_permit_canonical'),
  rec1PermitSha: cText('rec1_permit_sha'),
  rec1Status: cText('rec1_status'),
  rec1RetireCanonical: cText('rec1_retire_canonical'),
  rec1RetireSha: cText('rec1_retire_sha'),
  rec2PermitCanonical: cText('rec2_permit_canonical'),
  rec2PermitSha: cText('rec2_permit_sha'),
  rec2Status: cText('rec2_status'),
  rec2RetireCanonical: cText('rec2_retire_canonical'),
  rec2RetireSha: cText('rec2_retire_sha'),
});
interface RecoveryRefs {
  rec1PermitCanonical: unknown;
  rec1PermitSha: unknown;
  rec1Status: unknown;
  rec1RetireCanonical: unknown;
  rec1RetireSha: unknown;
  rec2PermitCanonical: unknown;
  rec2PermitSha: unknown;
  rec2Status: unknown;
  rec2RetireCanonical: unknown;
  rec2RetireSha: unknown;
}
const slotCheck = (p: unknown, s: unknown, st: unknown, rp: unknown, rs: unknown): SQL =>
  sql`((${p} IS NULL AND ${s} IS NULL AND ${st} IS NULL AND ${rp} IS NULL AND ${rs} IS NULL) OR (${p} IS NOT NULL AND ${s} IS NOT NULL AND ${bytes(p, 4 * KiB)} AND ${digest(s)} AND ${st} IS NOT NULL AND ${oneOf(st, ['reserved', 'consumed', 'retired'])} AND ((${st} = 'retired' AND ${rp} IS NOT NULL AND ${rs} IS NOT NULL AND ${bytes(rp, 4 * KiB)} AND ${digest(rs)}) OR (${st} <> 'retired' AND ${rp} IS NULL AND ${rs} IS NULL))))`;
const recoveryChecks = (name: string, t: RecoveryRefs): PgTableExtraConfigValue[] => [
  check(`${name}_rec1_ck`, slotCheck(t.rec1PermitCanonical, t.rec1PermitSha, t.rec1Status, t.rec1RetireCanonical, t.rec1RetireSha)),
  check(`${name}_rec2_ck`, slotCheck(t.rec2PermitCanonical, t.rec2PermitSha, t.rec2Status, t.rec2RetireCanonical, t.rec2RetireSha)),
  // Generation 2 absent unless generation 1 is retired; no generation 3 exists.
  check(
    `${name}_rec_order_ck`,
    sql`(${t.rec2PermitCanonical} IS NULL) OR (${t.rec2PermitCanonical} IS NOT NULL AND ${t.rec1Status} IS NOT NULL AND ${t.rec1Status} = 'retired')`,
  ),
];
const recoveryOctets = (t: RecoveryRefs): unknown[] => [
  t.rec1PermitCanonical, t.rec1PermitSha, t.rec1Status, t.rec1RetireCanonical, t.rec1RetireSha,
  t.rec2PermitCanonical, t.rec2PermitSha, t.rec2Status, t.rec2RetireCanonical, t.rec2RetireSha,
];

export const fxPermission = fixtureSchema.table(
  'fx_permission',
  {
    ownerId: cText('owner_id').primaryKey(),
    enabled: boolean('enabled').notNull(),
    epoch: integer('epoch').notNull(),
    readAllowed: boolean('read_allowed').notNull(),
    writeAllowed: boolean('write_allowed').notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    foreignKey({ name: 'fx_permission_owner_fk', columns: [t.ownerId], foreignColumns: [ownerUserId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check('fx_permission_owner_ck', bytes(t.ownerId, 256)),
    check('fx_permission_epoch_ck', intIn(t.epoch, 1, INT31_MAX)),
    // Both flags require enabled.
    check('fx_permission_flags_ck', sql`((NOT ${t.readAllowed}) OR ${t.enabled}) AND ((NOT ${t.writeAllowed}) OR ${t.enabled})`),
  ],
);

export const fxCatalogue = fixtureSchema.table(
  'fx_catalogue',
  {
    ownerId: cText('owner_id').notNull(),
    catalogueId: uuid('catalogue_id').notNull(),
    seedCanonical: cText('seed_canonical').notNull(),
    seedSha: cText('seed_sha').notNull(),
    sourceRef: cText('source_ref').notNull(),
    profileRef: cText('profile_ref').notNull(),
    policyRef: cText('policy_ref').notNull(),
    catalogueSha: cText('catalogue_sha').notNull(),
    mountedRootId: uuid('mounted_root_id').notNull(),
    mountedRootCanonical: cText('mounted_root_canonical').notNull(),
    mountedRootSha: cText('mounted_root_sha').notNull(),
    revisionCanonical: cText('revision_canonical').notNull(),
    revisionSha: cText('revision_sha').notNull(),
    allowedAttachmentId: uuid('allowed_attachment_id').notNull(),
    allowedReleaseId: uuid('allowed_release_id').notNull(),
    allowedGrantId: uuid('allowed_grant_id').notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    primaryKey({ name: 'fx_catalogue_pk', columns: [t.ownerId, t.catalogueId] }),
    // catalogueF = [catalogue_id, catalogue_sha] commits the complete record; mounts bind it exactly.
    unique('fx_catalogue_binding_uq').on(
      t.ownerId, t.catalogueId, t.catalogueSha, t.mountedRootId, t.mountedRootSha,
      t.allowedAttachmentId, t.allowedReleaseId, t.allowedGrantId,
    ),
    foreignKey({ name: 'fx_catalogue_owner_fk', columns: [t.ownerId], foreignColumns: [fxPermission.ownerId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check(
      'fx_catalogue_uuid_ck',
      sql`${v4(t.catalogueId)} AND ${v4(t.mountedRootId)} AND ${v4(t.allowedAttachmentId)} AND ${v4(t.allowedReleaseId)} AND ${v4(t.allowedGrantId)}`,
    ),
    check('fx_catalogue_sha_ck', digest(t.catalogueSha)),
    // Mounted root canonical (single member) + digest, <=32KiB like any fixture root.
    check('fx_catalogue_root_ck', sql`${bytes(t.mountedRootCanonical, 32 * KiB)} AND ${digest(t.mountedRootSha)}`),
    check('fx_catalogue_seed_ck', sql`${bytes(t.seedCanonical, 64 * KiB)} AND ${digest(t.seedSha)}`),
    check('fx_catalogue_revision_ck', sql`${bytes(t.revisionCanonical, 64 * KiB)} AND ${digest(t.revisionSha)}`),
    check(
      'fx_catalogue_refs_ck',
      sql`${bytes(t.sourceRef, 256)} AND ${bytes(t.profileRef, 256)} AND ${bytes(t.policyRef, 256)}`,
    ),
  ],
);

export const fxMount = fixtureSchema.table(
  'fx_mount',
  {
    ownerId: cText('owner_id').notNull(),
    grantId: uuid('grant_id').notNull(),
    attachmentId: uuid('attachment_id').notNull(),
    releaseId: uuid('release_id').notNull(),
    catalogueId: uuid('catalogue_id').notNull(),
    catalogueSha: cText('catalogue_sha').notNull(),
    mountedRootId: uuid('mounted_root_id').notNull(),
    mountedRootSha: cText('mounted_root_sha').notNull(),
    releaseEpoch: integer('release_epoch').notNull(),
    grantEpoch: integer('grant_epoch').notNull(),
    enabled: boolean('enabled').notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    primaryKey({ name: 'fx_mount_pk', columns: [t.ownerId, t.grantId] }),
    foreignKey({
      name: 'fx_mount_catalogue_fk',
      columns: [t.ownerId, t.catalogueId, t.catalogueSha, t.mountedRootId, t.mountedRootSha, t.attachmentId, t.releaseId, t.grantId],
      foreignColumns: [
        fxCatalogue.ownerId, fxCatalogue.catalogueId, fxCatalogue.catalogueSha, fxCatalogue.mountedRootId,
        fxCatalogue.mountedRootSha, fxCatalogue.allowedAttachmentId, fxCatalogue.allowedReleaseId, fxCatalogue.allowedGrantId,
      ],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check(
      'fx_mount_uuid_ck',
      sql`${v4(t.grantId)} AND ${v4(t.attachmentId)} AND ${v4(t.releaseId)} AND ${v4(t.catalogueId)} AND ${v4(t.mountedRootId)}`,
    ),
    check('fx_mount_sha_ck', sql`${digest(t.catalogueSha)} AND ${digest(t.mountedRootSha)}`),
    check('fx_mount_epoch_ck', sql`${intIn(t.releaseEpoch, 1, INT31_MAX)} AND ${intIn(t.grantEpoch, 1, INT31_MAX)}`),
  ],
);

export const fxBudget = fixtureSchema.table(
  'fx_budget',
  {
    manifestId: uuid('manifest_id').primaryKey(),
    openings: integer('openings').notNull(),
    operations: integer('operations').notNull(),
    chargedBytes: integer('charged_bytes').notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    check('fx_budget_manifest_ck', v4(t.manifestId)),
    check('fx_budget_openings_ck', intIn(t.openings, 0, 4)),
    check('fx_budget_operations_ck', intIn(t.operations, 0, 12)),
    check('fx_budget_bytes_ck', intIn(t.chargedBytes, 0, 32 * KiB * KiB)),
  ],
);

export const fxOpening = fixtureSchema.table(
  'fx_opening',
  {
    operationId: uuid('operation_id').primaryKey(),
    ownerId: cText('owner_id').notNull(),
    setupSha: cText('setup_sha').notNull(),
    requestSha: cText('request_sha').notNull(),
    prepId: uuid('prep_id').notNull(),
    prepCanonical: cText('prep_canonical').notNull(),
    prepSha: cText('prep_sha').notNull(),
    genesisRootId: uuid('genesis_root_id').notNull(),
    entriesCanonical: cText('entries_canonical').notNull(),
    entriesSha: cText('entries_sha').notNull(),
    ...recoveryColumns(),
  },
  (t): PgTableExtraConfigValue[] => [
    foreignKey({
      name: 'fx_opening_operation_fk',
      columns: [t.ownerId, t.operationId],
      foreignColumns: [opOwner, opId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    unique('fx_opening_prep_uq').on(t.prepId),
    check('fx_opening_uuid_ck', sql`${v4(t.operationId)} AND ${v4(t.prepId)} AND ${v4(t.genesisRootId)}`),
    check('fx_opening_owner_ck', bytes(t.ownerId, 256)),
    check('fx_opening_sha_ck', sql`${digest(t.setupSha)} AND ${digest(t.requestSha)}`),
    check('fx_opening_prep_ck', sql`${bytes(t.prepCanonical, 512 * KiB)} AND ${digest(t.prepSha)}`),
    check('fx_opening_entries_ck', sql`${bytes(t.entriesCanonical, 16 * KiB)} AND ${digest(t.entriesSha)}`),
    ...recoveryChecks('fx_opening', t),
    // Whole logical row <= 512KiB including both maximum recovery slots.
    check(
      'fx_opening_row_ck',
      sql`(${octetSum([t.ownerId, t.setupSha, t.requestSha, t.prepCanonical, t.prepSha, t.entriesCanonical, t.entriesSha, ...recoveryOctets(t)])}) <= ${num(512 * KiB)}`,
    ),
  ],
);

export const fxRevision = fixtureSchema.table(
  'fx_revision',
  {
    libraryId: uuid('library_id').notNull(),
    documentId: uuid('document_id').notNull(),
    revisionId: cText('revision_id').notNull(),
    generation: integer('generation').notNull(),
    versionId: uuid('version_id').notNull(),
    storageScopeId: uuid('storage_scope_id').notNull(),
    slotId: uuid('slot_id').notNull(),
    origin: cText('origin').notNull(),
    role: cText('role').notNull(),
    path: cText('path').notNull(),
    tupleCanonical: cText('tuple_canonical').notNull(),
    tupleSha: cText('tuple_sha').notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    primaryKey({ name: 'fx_revision_pk', columns: [t.libraryId, t.documentId, t.revisionId, t.generation] }),
    unique('fx_revision_version_uq').on(t.libraryId, t.versionId),
    check(
      'fx_revision_uuid_ck',
      sql`${v4(t.libraryId)} AND ${v4(t.documentId)} AND ${v4(t.versionId)} AND ${v4(t.storageScopeId)} AND ${v4(t.slotId)}`,
    ),
    // revisionId is the fixture digest of the entire canonical tuple; fixture generation is 1 only.
    check('fx_revision_digest_ck', sql`${digest(t.revisionId)} AND ${digest(t.tupleSha)} AND ${t.revisionId} = ${t.tupleSha}`),
    check('fx_revision_generation_ck', sql`${t.generation} = 1`),
    check('fx_revision_origin_ck', oneOf(t.origin, ['genesis', 'publication'])),
    check('fx_revision_role_ck', oneOf(t.role, ROLES)),
    check('fx_revision_path_ck', bytes(t.path, 512)),
    check('fx_revision_tuple_ck', bytes(t.tupleCanonical, 192 * KiB)),
    // Whole logical row: genesis <= 192KiB, publication <= 128KiB.
    check(
      'fx_revision_row_ck',
      sql`((${t.origin} = 'genesis' AND (${octetSum([t.revisionId, t.versionId, t.role, t.path, t.tupleCanonical, t.tupleSha])}) <= ${num(192 * KiB)}) OR (${t.origin} = 'publication' AND (${octetSum([t.revisionId, t.versionId, t.role, t.path, t.tupleCanonical, t.tupleSha])}) <= ${num(128 * KiB)}))`,
    ),
  ],
);

export const fxRoot = fixtureSchema.table(
  'fx_root',
  {
    libraryId: uuid('library_id').notNull(),
    ordinal: integer('ordinal').notNull(),
    rootId: uuid('root_id').notNull(),
    rootDigest: cText('root_digest').notNull(),
    parentOrdinal: integer('parent_ordinal'),
    parentRootId: uuid('parent_root_id'),
    membersCanonical: cText('members_canonical').notNull(),
    membersSha: cText('members_sha').notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    primaryKey({ name: 'fx_root_pk', columns: [t.libraryId, t.ordinal] }),
    unique('fx_root_id_uq').on(t.libraryId, t.rootId),
    unique('fx_root_ordinal_id_uq').on(t.libraryId, t.ordinal, t.rootId),
    foreignKey({
      name: 'fx_root_parent_fk',
      columns: [t.libraryId, t.parentOrdinal, t.parentRootId],
      foreignColumns: [t.libraryId, t.ordinal, t.rootId],
    })
      .onDelete('no action')
      .onUpdate('no action'),
    check('fx_root_uuid_ck', sql`${v4(t.libraryId)} AND ${v4(t.rootId)} AND ${v4OrNull(t.parentRootId)}`),
    check('fx_root_ordinal_ck', intIn(t.ordinal, 0, 2048)),
    check('fx_root_digest_ck', digest(t.rootDigest)),
    // Parent null iff ordinal 0; never self-parent.
    check(
      'fx_root_parent_ck',
      sql`(${t.ordinal} = 0 AND ${t.parentRootId} IS NULL AND ${t.parentOrdinal} IS NULL) OR (${t.ordinal} > 0 AND ${t.parentRootId} IS NOT NULL AND ${t.parentOrdinal} IS NOT NULL AND ${t.parentOrdinal} = ${t.ordinal} - 1 AND ${t.parentRootId} <> ${t.rootId})`,
    ),
    // members_canonical is a JSON array of at most 28 member tuples (sorted order is not DB-checked).
    check(
      'fx_root_member_count_ck',
      sql`CASE WHEN jsonb_typeof((${t.membersCanonical})::jsonb) = 'array' THEN jsonb_array_length((${t.membersCanonical})::jsonb) BETWEEN 1 AND 28 ELSE false END`,
    ),
    check('fx_root_members_ck', sql`${bytes(t.membersCanonical, 32 * KiB)} AND ${digest(t.membersSha)}`),
  ],
);

export const fxCustody = fixtureSchema.table(
  'fx_custody',
  {
    operationId: uuid('operation_id').primaryKey(),
    ownerId: cText('owner_id').notNull(),
    stageId: uuid('stage_id').notNull(),
    stageCanonical: cText('stage_canonical').notNull(),
    stageSha: cText('stage_sha').notNull(),
    planId: uuid('plan_id').notNull(),
    planCanonical: cText('plan_canonical').notNull(),
    planSha: cText('plan_sha').notNull(),
    stageState: cText('stage_state').notNull(),
    fence: integer('fence').notNull(),
    effectState: cText('effect_state').notNull(),
    startId: uuid('start_id'),
    startCanonical: cText('start_canonical'),
    startSha: cText('start_sha'),
    bindId: uuid('bind_id'),
    bindCanonical: cText('bind_canonical'),
    bindSha: cText('bind_sha'),
    bindDisposition: cText('bind_disposition'),
    runId: uuid('run_id'),
    invocationId: uuid('invocation_id'),
    invocationCanonical: cText('invocation_canonical'),
    invocationSha: cText('invocation_sha'),
    dispatchId: uuid('dispatch_id'),
    dispatchCanonical: cText('dispatch_canonical'),
    dispatchSha: cText('dispatch_sha'),
    settlementId: uuid('settlement_id'),
    settlementCanonical: cText('settlement_canonical'),
    settlementSha: cText('settlement_sha'),
    settlementOutcome: cText('settlement_outcome'),
    terminalEventId: uuid('terminal_event_id'),
    terminalEventSha: cText('terminal_event_sha'),
    refusedId: uuid('refused_id'),
    refusedCanonical: cText('refused_canonical'),
    refusedSha: cText('refused_sha'),
    bodyId: uuid('body_id'),
    bodyCanonical: cText('body_canonical'),
    bodySha: cText('body_sha'),
    sealId: uuid('seal_id'),
    sealCanonical: cText('seal_canonical'),
    sealSha: cText('seal_sha'),
    resultId: uuid('result_id'),
    resultCanonical: cText('result_canonical'),
    resultSha: cText('result_sha'),
    preparedId: uuid('prepared_id'),
    preparedCanonical: cText('prepared_canonical'),
    preparedSha: cText('prepared_sha'),
    ...recoveryColumns(),
  },
  (t): PgTableExtraConfigValue[] => [
    foreignKey({
      name: 'fx_custody_operation_fk',
      columns: [t.ownerId, t.operationId],
      foreignColumns: [opOwner, opId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    unique('fx_custody_stage_uq').on(t.stageId),
    unique('fx_custody_result_prepared_uq').on(t.operationId, t.stageId, t.resultId, t.preparedId),
    // Terminal event FK (to fx_event, same operation and exact event digest) is added after both tables exist.
    check('fx_custody_uuid_ck', sql`${v4(t.operationId)} AND ${v4(t.stageId)} AND ${v4(t.planId)} AND ${v4OrNull(t.runId)} AND ${v4OrNull(t.terminalEventId)}`),
    check('fx_custody_owner_ck', bytes(t.ownerId, 256)),
    check('fx_custody_stage_ck', sql`${bytes(t.stageCanonical, 8 * KiB)} AND ${digest(t.stageSha)}`),
    check('fx_custody_plan_ck', sql`${bytes(t.planCanonical, 8 * KiB)} AND ${digest(t.planSha)}`),
    check('fx_custody_stage_state_ck', oneOf(t.stageState, STAGE_STATES)),
    check('fx_custody_fence_ck', intIn(t.fence, 0, 1)),
    check('fx_custody_effect_enum_ck', oneOf(t.effectState, EFFECT_STATES)),
    check('fx_custody_start_ck', triple(t.startId, t.startCanonical, t.startSha, 2 * KiB)),
    check('fx_custody_bind_ck', triple(t.bindId, t.bindCanonical, t.bindSha, 2 * KiB)),
    check('fx_custody_invocation_ck', triple(t.invocationId, t.invocationCanonical, t.invocationSha, 4 * KiB)),
    check('fx_custody_dispatch_ck', triple(t.dispatchId, t.dispatchCanonical, t.dispatchSha, 4 * KiB)),
    check('fx_custody_settlement_ck', triple(t.settlementId, t.settlementCanonical, t.settlementSha, 4 * KiB)),
    check('fx_custody_refused_ck', triple(t.refusedId, t.refusedCanonical, t.refusedSha, 64 * KiB)),
    check('fx_custody_body_ck', triple(t.bodyId, t.bodyCanonical, t.bodySha, 64 * KiB)),
    check('fx_custody_seal_ck', triple(t.sealId, t.sealCanonical, t.sealSha, 4 * KiB)),
    check('fx_custody_result_ck', triple(t.resultId, t.resultCanonical, t.resultSha, 4 * KiB)),
    check('fx_custody_prepared_ck', triple(t.preparedId, t.preparedCanonical, t.preparedSha, 8 * KiB)),
    check('fx_custody_terminal_pair_ck', sql`${bothOrNeither(t.terminalEventId, t.terminalEventSha)} AND ((${t.terminalEventSha} IS NULL) OR (${t.terminalEventSha} IS NOT NULL AND ${digest(t.terminalEventSha)}))`),
    // Bind disposition present iff Bind retained; run_id nonnull iff bound; Bind requires Start.
    check('fx_custody_bind_disposition_ck', sql`(${t.bindId} IS NULL AND ${t.bindDisposition} IS NULL AND ${t.runId} IS NULL) OR (${t.bindId} IS NOT NULL AND ${t.startId} IS NOT NULL AND ${t.bindDisposition} IS NOT NULL AND ((${t.bindDisposition} = 'bound' AND ${t.runId} IS NOT NULL) OR (${t.bindDisposition} = 'late' AND ${t.runId} IS NULL)))`),
    // effect_state exact null/fence shapes (CUSTODY 4.2); closed-undispatched has terminal event and no result chain.
    check(
      'fx_custody_effect_shape_ck',
      sql`(${t.effectState} = 'none' AND ${t.invocationId} IS NULL AND ${t.dispatchId} IS NULL AND ${t.settlementId} IS NULL AND ${t.settlementOutcome} IS NULL AND ${t.fence} = 0) OR (${t.effectState} = 'reserved' AND ${t.startId} IS NOT NULL AND ${t.invocationId} IS NOT NULL AND ${t.dispatchId} IS NULL AND ${t.settlementId} IS NULL AND ${t.settlementOutcome} IS NULL AND ${t.fence} = 0) OR (${t.effectState} = 'dispatched' AND ${t.startId} IS NOT NULL AND ${t.invocationId} IS NOT NULL AND ${t.dispatchId} IS NOT NULL AND ${t.settlementId} IS NULL AND ${t.settlementOutcome} IS NULL AND ${t.fence} = 0) OR (${t.effectState} = 'settled' AND ${t.startId} IS NOT NULL AND ${t.invocationId} IS NOT NULL AND ${t.dispatchId} IS NOT NULL AND ${t.settlementId} IS NOT NULL AND ${t.settlementOutcome} IS NOT NULL AND ${t.settlementOutcome} = 'observed' AND ${t.fence} = 1) OR (${t.effectState} = 'closed-undispatched' AND ${t.startId} IS NOT NULL AND ${t.invocationId} IS NOT NULL AND ${t.dispatchId} IS NULL AND ${t.settlementId} IS NOT NULL AND ${t.settlementOutcome} IS NOT NULL AND ${t.settlementOutcome} = 'not-dispatched' AND ${t.fence} = 0 AND ${t.terminalEventId} IS NOT NULL AND ${t.bodyId} IS NULL AND ${t.sealId} IS NULL AND ${t.resultId} IS NULL AND ${t.preparedId} IS NULL AND ${t.rec1PermitCanonical} IS NULL)`,
    ),
    // Chain: no body after a pending/closed effect; seal/result/prepared ordered; refused excludes the chain.
    check('fx_custody_body_state_ck', sql`(${t.bodyId} IS NULL) OR (${t.bodyId} IS NOT NULL AND ${t.effectState} IN ('none', 'settled'))`),
    check(
      'fx_custody_chain_ck',
      sql`((${t.sealId} IS NULL) OR (${t.sealId} IS NOT NULL AND ${t.bodyId} IS NOT NULL)) AND ((${t.resultId} IS NULL) OR (${t.resultId} IS NOT NULL AND ${t.sealId} IS NOT NULL)) AND ((${t.preparedId} IS NULL) OR (${t.preparedId} IS NOT NULL AND ${t.resultId} IS NOT NULL)) AND ((${t.refusedId} IS NULL) OR (${t.refusedId} IS NOT NULL AND ${t.bodyId} IS NULL AND ${t.sealId} IS NULL AND ${t.resultId} IS NULL AND ${t.preparedId} IS NULL))`,
    ),
    check(
      'fx_custody_stage_chain_ck',
      sql`(${t.stageState} = 'open' AND ${t.sealId} IS NULL AND ${t.resultId} IS NULL AND ${t.preparedId} IS NULL) OR (${t.stageState} = 'sealed') OR (${t.stageState} = 'adopted' AND ${t.preparedId} IS NOT NULL)`,
    ),
    ...recoveryChecks('fx_custody', t),
    // Publication recovery requires a saved result subject.
    check('fx_custody_rec_subject_ck', sql`(${t.rec1PermitCanonical} IS NULL) OR (${t.rec1PermitCanonical} IS NOT NULL AND ${t.resultId} IS NOT NULL)`),
    // Whole logical row <= 192KiB including all copies and both maximum recovery slots.
    check(
      'fx_custody_row_ck',
      sql`(${octetSum([
        t.ownerId, t.stageCanonical, t.stageSha, t.planCanonical, t.planSha, t.stageState, t.effectState,
        t.startCanonical, t.startSha, t.bindCanonical, t.bindSha, t.bindDisposition,
        t.invocationCanonical, t.invocationSha, t.dispatchCanonical, t.dispatchSha,
        t.settlementCanonical, t.settlementSha, t.settlementOutcome, t.terminalEventSha,
        t.refusedCanonical, t.refusedSha, t.bodyCanonical, t.bodySha, t.sealCanonical, t.sealSha,
        t.resultCanonical, t.resultSha, t.preparedCanonical, t.preparedSha, ...recoveryOctets(t),
      ])}) <= ${num(192 * KiB)}`,
    ),
  ],
);

export const fxEvent = fixtureSchema.table(
  'fx_event',
  {
    operationId: uuid('operation_id').notNull(),
    eventId: uuid('event_id').notNull(),
    eventOrdinal: integer('event_ordinal').notNull(),
    eventKind: cText('event_kind').notNull(),
    eventCanonical: cText('event_canonical').notNull(),
    eventSha: cText('event_sha').notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    primaryKey({ name: 'fx_event_pk', columns: [t.operationId, t.eventId] }),
    unique('fx_event_ordinal_uq').on(t.operationId, t.eventOrdinal),
    unique('fx_event_sha_uq').on(t.operationId, t.eventId, t.eventSha),
    foreignKey({ name: 'fx_event_operation_fk', columns: [t.operationId], foreignColumns: [opId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check('fx_event_uuid_ck', sql`${v4(t.operationId)} AND ${v4(t.eventId)}`),
    check('fx_event_ordinal_ck', intIn(t.eventOrdinal, 1, 16)),
    check('fx_event_kind_ck', oneOf(t.eventKind, EVENT_KINDS)),
    check('fx_event_canonical_ck', sql`${bytes(t.eventCanonical, 4 * KiB)} AND ${digest(t.eventSha)}`),
    check('fx_event_row_ck', sql`(${octetSum([t.eventKind, t.eventCanonical, t.eventSha])}) <= ${num(4 * KiB)}`),
  ],
);

// Added after both tables exist (fx_event references the operation row, not fx_custody: preadmission events precede custody); in ddl.sql as ALTER TABLE.
export const fxCustodyTerminalFk = foreignKey({
  name: 'fx_custody_terminal_event_fk',
  columns: [fxCustody.operationId, fxCustody.terminalEventId, fxCustody.terminalEventSha],
  foreignColumns: [fxEvent.operationId, fxEvent.eventId, fxEvent.eventSha],
});

export const fxAdoption = fixtureSchema.table(
  'fx_adoption',
  {
    operationId: uuid('operation_id').primaryKey(),
    stageId: uuid('stage_id').notNull(),
    adoptionId: uuid('adoption_id').notNull(),
    resultId: uuid('result_id').notNull(),
    preparedId: uuid('prepared_id').notNull(),
    libraryId: uuid('library_id').notNull(),
    newRootId: uuid('new_root_id').notNull(),
    documentId: uuid('document_id').notNull(),
    revisionId: cText('revision_id').notNull(),
    generation: integer('generation').notNull(),
    adoptionCanonical: cText('adoption_canonical').notNull(),
    adoptionSha: cText('adoption_sha').notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    unique('fx_adoption_stage_uq').on(t.stageId),
    unique('fx_adoption_id_uq').on(t.adoptionId),
    foreignKey({
      name: 'fx_adoption_custody_fk',
      columns: [t.operationId, t.stageId, t.resultId, t.preparedId],
      foreignColumns: [fxCustody.operationId, fxCustody.stageId, fxCustody.resultId, fxCustody.preparedId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'fx_adoption_root_fk',
      columns: [t.libraryId, t.newRootId],
      foreignColumns: [fxRoot.libraryId, fxRoot.rootId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'fx_adoption_revision_fk',
      columns: [t.libraryId, t.documentId, t.revisionId, t.generation],
      foreignColumns: [fxRevision.libraryId, fxRevision.documentId, fxRevision.revisionId, fxRevision.generation],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check(
      'fx_adoption_uuid_ck',
      sql`${v4(t.operationId)} AND ${v4(t.stageId)} AND ${v4(t.adoptionId)} AND ${v4(t.resultId)} AND ${v4(t.preparedId)} AND ${v4(t.libraryId)} AND ${v4(t.newRootId)} AND ${v4(t.documentId)}`,
    ),
    check('fx_adoption_revision_ck', sql`${digest(t.revisionId)} AND ${t.generation} = 1`),
    check('fx_adoption_tuple_ck', sql`${bytes(t.adoptionCanonical, 8 * KiB)} AND ${digest(t.adoptionSha)}`),
  ],
);

export const fixtureRelations = [
  fxPermission, fxCatalogue, fxMount, fxBudget, fxOpening,
  fxRevision, fxRoot, fxCustody, fxAdoption, fxEvent,
] as const;
