import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import {
  acknowledgePermitIssue,
  authorizeOriginPermit,
  createReservedEffectSlot,
  issuePermit,
  markEffectReturned,
  settleEffectVerified,
} from '../dist/internal/effects.js';
import { LibraryError } from '../dist/server/capture.js';
import { buildEvidenceSnapshot } from '../dist/internal/evidence.js';
import {
  commitmentAdoption,
  commitmentNamespace,
  commitmentPreparation,
  commitmentRoot,
  passageRequest,
} from '../dist/server/identity-codec.js';
import { createLibraryService } from '../dist/server/index.js';
import * as persistence from '../dist/persistence/index.js';

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const PUBLICATION_SOURCE = join(MODULE_DIR, '../src/server/publication.ts');
const SERVICE_SOURCE = join(MODULE_DIR, '../src/server/service.ts');
const INDEX_SOURCE = join(MODULE_DIR, '../src/server/index.ts');

const requireFromDb = createRequire(join(MODULE_DIR, '../package.json'));
requireFromDb(requireFromDb.resolve('pg', { paths: [requireFromDb.resolve('@offscreen/db')] }));

const LIB_E12_DEFERRED_PROOF = Object.freeze([
  'native caller rollback',
  'two sessions',
  'lost ACK',
]);

const DIGEST = {
  namespace: '9502c5004bdddacf10959f2063b4fe78eafaa1e61cdf3d040d49d1f73dbea023',
  prepare: '7909c883617b544deaeecaf354075a150f886c870ffa9de2a657667f4fd072fb',
  adopt: '52e054122a379f14ef2b262bb32b13a4252367507e5722c151df62ff2affd637',
  passageRequest: 'd65e90f23a03e52e21486e0c4fa8cc643d839566cf29deab5d65b7d063f4abf3',
};

const CANONICAL = {
  prepare: String.raw`["library.prepare.v1","00000000-0000-4000-8000-000000000017",["owner","00000000-0000-4000-8000-000000000001","00000000-0000-4000-8000-000000000002","00000000-0000-4000-8000-000000000003"],[["00000000-0000-4000-8000-000000000006","00000000-0000-4000-8000-000000000007","0000000000000000000000000000000000000000000000000000000000000001","library.root.v1"],["00000000-0000-4000-8000-000000000008","0000000000000000000000000000000000000000000000000000000000000002"]],["00000000-0000-4000-8000-000000000015","0000000000000000000000000000000000000000000000000000000000000006"],["00000000-0000-4000-8000-000000000014","0000000000000000000000000000000000000000000000000000000000000005"],["00000000-0000-4000-8000-000000000016","0000000000000000000000000000000000000000000000000000000000000007"],[["00000000-0000-4000-8000-000000000009","00000000-0000-4000-8000-00000000000a",1,"00000000-0000-4000-8000-00000000000b",1]],"9502c5004bdddacf10959f2063b4fe78eafaa1e61cdf3d040d49d1f73dbea023",["00000000-0000-4000-8000-000000000006","00000000-0000-4000-8000-000000000019","000000000000000000000000000000000000000000000000000000000000000a","library.root.v1"],["00000000-0000-4000-8000-000000000005","00000000-0000-4000-8000-000000000018","0000000000000000000000000000000000000000000000000000000000000009",1],"00000000-0000-4000-8000-00000000001e",[["00000000-0000-4000-8000-00000000000f","00000000-0000-4000-8000-000000000010","lore/𐀀.md",["00000000-0000-4000-8000-000000000005","00000000-0000-4000-8000-00000000000e","0000000000000000000000000000000000000000000000000000000000000004",1],["lore","canon","storyteller-private","Lore",[[[[["00000000-0000-4000-8000-000000000006","00000000-0000-4000-8000-000000000007","0000000000000000000000000000000000000000000000000000000000000001","library.root.v1"],["00000000-0000-4000-8000-000000000008","0000000000000000000000000000000000000000000000000000000000000002"]],"00000000-0000-4000-8000-000000000009","00000000-0000-4000-8000-00000000000c"],"supports","markdown.v1",0,1,"00000000-0000-4000-8000-00000000000d","0000000000000000000000000000000000000000000000000000000000000003"]]],null]]]`,
  adopt: String.raw`["library.adopt.v1","00000000-0000-4000-8000-00000000001f",["owner","00000000-0000-4000-8000-000000000001","00000000-0000-4000-8000-000000000002","00000000-0000-4000-8000-000000000003"],["00000000-0000-4000-8000-000000000017","0000000000000000000000000000000000000000000000000000000000000008"],["00000000-0000-4000-8000-000000000006","00000000-0000-4000-8000-000000000019","000000000000000000000000000000000000000000000000000000000000000a","library.root.v1"],["00000000-0000-4000-8000-000000000005","00000000-0000-4000-8000-000000000018","0000000000000000000000000000000000000000000000000000000000000009",1],"00000000-0000-4000-8000-00000000001e"]`,
  passageRequest: String.raw`["library.passage-request.v1","00000000-0000-4000-8000-000000000017",["owner","00000000-0000-4000-8000-000000000001","00000000-0000-4000-8000-000000000002","00000000-0000-4000-8000-000000000003"],[["00000000-0000-4000-8000-000000000006","00000000-0000-4000-8000-000000000007","0000000000000000000000000000000000000000000000000000000000000001","library.root.v1"],["00000000-0000-4000-8000-000000000008","0000000000000000000000000000000000000000000000000000000000000002"]],["00000000-0000-4000-8000-000000000016","0000000000000000000000000000000000000000000000000000000000000007"],["00000000-0000-4000-8000-000000000014","0000000000000000000000000000000000000000000000000000000000000005"],["00000000-0000-4000-8000-000000000015","0000000000000000000000000000000000000000000000000000000000000006"],["00000000-0000-4000-8000-000000000005","9502c5004bdddacf10959f2063b4fe78eafaa1e61cdf3d040d49d1f73dbea023"],"00000000-0000-4000-8000-000000000018","Scene",["a\u0000b"],"00000000-0000-4000-8000-000000000019","00000000-0000-4000-8000-000000000032","00000000-0000-4000-8000-00000000001e",[[["00000000-0000-4000-8000-000000000011","00000000-0000-4000-8000-000000000012","00000000-0000-4000-8000-000000000013"],"lore/𐀀.md",null,["00000000-0000-4000-8000-000000000005","00000000-0000-4000-8000-00000000000e","0000000000000000000000000000000000000000000000000000000000000004",1],["lore","canon","storyteller-private","Lore",[[[[["00000000-0000-4000-8000-000000000006","00000000-0000-4000-8000-000000000007","0000000000000000000000000000000000000000000000000000000000000001","library.root.v1"],["00000000-0000-4000-8000-000000000008","0000000000000000000000000000000000000000000000000000000000000002"]],"00000000-0000-4000-8000-000000000009","00000000-0000-4000-8000-00000000000c"],"supports","markdown.v1",0,1,"00000000-0000-4000-8000-00000000000d","0000000000000000000000000000000000000000000000000000000000000003"]]]]]]`,
};

const missionScope = {
  ownerId: 'owner',
  campaignId: '00000000-0000-4000-8000-000000000001',
  operationId: '00000000-0000-4000-8000-000000000002',
  missionId: '00000000-0000-4000-8000-000000000003',
};

const STORY_SCOPE_ID = '00000000-0000-4000-8000-000000000005';
const STAGE_ID = '00000000-0000-4000-8000-000000000011';
const PREP_ID = '00000000-0000-4000-8000-000000000017';
const PREPARED_DIGEST_GOLDEN =
  '0000000000000000000000000000000000000000000000000000000000000008';

function runtimeVerifiedPreparationDigest() {
  const view = storyView();
  const metadata = runtimeLoreMetadata(view);
  const members = [
    {
      memberId: '00000000-0000-4000-8000-00000000000f',
      versionId: '00000000-0000-4000-8000-000000000010',
      path: 'lore/𐀀.md',
      scopeId: STORY_SCOPE_ID,
      revision: {
        documentId: '00000000-0000-4000-8000-00000000000e',
        revisionId: '0000000000000000000000000000000000000000000000000000000000000004',
        generation: 1,
      },
      metadata,
      baseVersionId: null,
    },
    {
      memberId: '00000000-0000-4000-8000-000000000032',
      versionId: '00000000-0000-4000-8000-00000000001e',
      path: 'scenes/00000000-0000-4000-8000-000000000018.json',
      scopeId: STORY_SCOPE_ID,
      revision: {
        documentId: '00000000-0000-4000-8000-000000000018',
        revisionId: '0000000000000000000000000000000000000000000000000000000000000009',
        generation: 1,
      },
      metadata: {
        role: 'source-passage',
        authority: 'canon',
        visibility: 'player-known',
        title: 'Scene',
        provenance: [{ kind: 'reserved-scene', sceneId: '00000000-0000-4000-8000-000000000018' }],
      },
      baseVersionId: null,
    },
  ];
  const nextRootCommitment = commitmentRoot({
    libraryId: view.storyRoot.libraryId,
    rootId: '00000000-0000-4000-8000-000000000019',
    ordinal: 2,
    parent: view.storyRoot,
    kind: 'story',
    scopeId: STORY_SCOPE_ID,
    resultingMemberCount: 3,
    members,
  });
  return commitmentPreparation({
    prepId: PREP_ID,
    scope: missionScope,
    view,
    seal: {
      id: '00000000-0000-4000-8000-000000000015',
      digest: '0000000000000000000000000000000000000000000000000000000000000006',
    },
    body: {
      id: '00000000-0000-4000-8000-000000000014',
      digest: '0000000000000000000000000000000000000000000000000000000000000005',
    },
    result: {
      id: '00000000-0000-4000-8000-000000000016',
      digest: '0000000000000000000000000000000000000000000000000000000000000007',
    },
    capturedGrantTuples: grants,
    namespaceDigest: DIGEST.namespace,
    nextRoot: {
      libraryId: view.storyRoot.libraryId,
      rootId: '00000000-0000-4000-8000-000000000019',
      digest: nextRootCommitment.digest,
      format: 'library.root.v1',
    },
    passageRevision: {
      scopeId: STORY_SCOPE_ID,
      revision: {
        documentId: '00000000-0000-4000-8000-000000000018',
        revisionId: '0000000000000000000000000000000000000000000000000000000000000009',
        generation: 1,
      },
    },
    passageMemberVersionId: '00000000-0000-4000-8000-00000000001e',
    members,
  }).digest;
}

const RESULT_REF = {
  id: '00000000-0000-4000-8000-000000000016',
  digest: '0000000000000000000000000000000000000000000000000000000000000007',
};
const PREPARED_REF = { id: PREP_ID, digest: PREPARED_DIGEST_GOLDEN };

const grants = [
  [
    '00000000-0000-4000-8000-000000000009',
    '00000000-0000-4000-8000-00000000000a',
    1,
    '00000000-0000-4000-8000-00000000000b',
    1,
  ],
];

const PREPARED_DIGEST_RUNTIME = runtimeVerifiedPreparationDigest();
const PREPARED_REF_RUNTIME = { id: PREP_ID, digest: PREPARED_DIGEST_RUNTIME };

function storyView() {
  return {
    storyRoot: {
      libraryId: '00000000-0000-4000-8000-000000000006',
      rootId: '00000000-0000-4000-8000-000000000007',
      digest: '0000000000000000000000000000000000000000000000000000000000000001',
      format: 'library.root.v1',
    },
    attachments: {
      id: '00000000-0000-4000-8000-000000000008',
      digest: '0000000000000000000000000000000000000000000000000000000000000002',
    },
  };
}

function loreEvidence(view = storyView()) {
  return {
    handle: {
      view,
      attachmentId: '00000000-0000-4000-8000-000000000009',
      memberVersionId: '00000000-0000-4000-8000-00000000000c',
    },
    relation: 'supports',
    projectionId: 'markdown.v1',
    offset: 0,
    length: 1,
    consultationId: '00000000-0000-4000-8000-00000000000d',
    sliceSha256: '0000000000000000000000000000000000000000000000000000000000000003',
  };
}

// Runtime recording-store variant: no seeded evidence shelf, so no consultation evidence; the
// retained digest is the deterministic empty-evidence digest (runtime evidence not proven here).
function runtimeLoreMetadata(view = storyView()) {
  return { ...loreMetadata(view), provenance: [] };
}

function loreMetadata(view = storyView()) {
  return {
    role: 'lore',
    authority: 'canon',
    visibility: 'storyteller-private',
    title: 'Lore',
    provenance: [loreEvidence(view)],
  };
}

function assertCommitment(name, result, expectedCanonical, expectedDigest) {
  assert.equal(result.canonical, expectedCanonical, `${name}: canonical mismatch`);
  assert.equal(result.digest, expectedDigest, `${name}: digest mismatch`);
}

function assertLibraryError(fn, code) {
  assert.throws(fn, (error) => error instanceof LibraryError && error.code === code);
}

function functionBody(source, name, { exported = true } = {}) {
  const patterns = exported
    ? [`export async function ${name}`, `export function ${name}`]
    : [`async function ${name}`, `function ${name}`];
  let start = -1;
  for (const pattern of patterns) {
    const idx = source.indexOf(pattern);
    if (idx >= 0) {
      start = idx;
      break;
    }
  }
  assert.ok(start >= 0, `missing function ${name}`);
  const paramOpen = source.indexOf('(', start);
  let parenDepth = 0;
  let paramClose = -1;
  for (let i = paramOpen; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '(') parenDepth += 1;
    if (ch === ')') {
      parenDepth -= 1;
      if (parenDepth === 0) {
        paramClose = i;
        break;
      }
    }
  }
  const braceOpen = source.indexOf('{', paramClose);
  let braceDepth = 0;
  for (let i = braceOpen; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') braceDepth += 1;
    if (ch === '}') {
      braceDepth -= 1;
      if (braceDepth === 0) {
        return source.slice(braceOpen, i + 1);
      }
    }
  }
  throw new Error(`unterminated body for ${name}`);
}

function verifiedPassagePermitState() {
  const permitId = '00000000-0000-4000-8000-000000000091';
  const executorId = 'adoption-contract';
  const base = createReservedEffectSlot({
    originalItemId: PREP_ID,
    originalCanonical: CANONICAL.passageRequest,
    originalDigest: DIGEST.passageRequest,
  });
  let slot = issuePermit(base, {
    executorId,
    attemptId: '00000000-0000-4000-8000-000000000090',
    permitId,
  });
  slot = acknowledgePermitIssue(slot, 'confirmed');
  authorizeOriginPermit(slot, permitId, executorId);
  slot = markEffectReturned(slot, { permitId, executorId, outcomeCode: 'ok' });
  slot = settleEffectVerified(slot, {
    permitId,
    executorId,
    attemptNumber: 1,
    confirmedRef: {
      documentId: '00000000-0000-4000-8000-000000000018',
      revisionId: '0000000000000000000000000000000000000000000000000000000000000009',
      generation: 1,
    },
  });
  return [slot];
}

function sparseDeltaPayload() {
  return {
    parentOrdinal: 1,
    parentMemberCount: 1,
    candidates: [
      {
        artifactId: '00000000-0000-4000-8000-000000000012',
        memberId: '00000000-0000-4000-8000-00000000000f',
        versionId: '00000000-0000-4000-8000-000000000010',
      },
    ],
    // Verified preparation: nonnull retained evidence digest (deterministic empty-evidence digest).
    evidenceSnapshotDigest: buildEvidenceSnapshot([]).digest,
  };
}

function passageCommitmentInput(view = storyView(), metadataOf = loreMetadata) {
  return {
    prepId: PREP_ID,
    scope: missionScope,
    view,
    result: {
      id: '00000000-0000-4000-8000-000000000016',
      digest: '0000000000000000000000000000000000000000000000000000000000000007',
    },
    body: {
      id: '00000000-0000-4000-8000-000000000014',
      digest: '0000000000000000000000000000000000000000000000000000000000000005',
    },
    seal: {
      id: '00000000-0000-4000-8000-000000000015',
      digest: '0000000000000000000000000000000000000000000000000000000000000006',
    },
    namespace: {
      scopeId: STORY_SCOPE_ID,
      namespaceDigest: DIGEST.namespace,
    },
    sceneId: '00000000-0000-4000-8000-000000000018',
    title: 'Scene',
    paragraphs: ['a\u0000b'],
    reservedRootId: '00000000-0000-4000-8000-000000000019',
    passageSlotId: '00000000-0000-4000-8000-000000000032',
    passageVersionId: '00000000-0000-4000-8000-00000000001e',
    selected: [
      {
        artifact: {
          stageId: STAGE_ID,
          artifactId: '00000000-0000-4000-8000-000000000012',
          versionId: '00000000-0000-4000-8000-000000000013',
        },
        targetPath: 'lore/𐀀.md',
        baseVersionId: null,
        scopeId: STORY_SCOPE_ID,
        revision: {
          documentId: '00000000-0000-4000-8000-00000000000e',
          revisionId: '0000000000000000000000000000000000000000000000000000000000000004',
          generation: 1,
        },
        metadata: metadataOf(view),
      },
    ],
  };
}

function adoptionCommitmentInput(overrides = {}) {
  return {
    receiptId: '00000000-0000-4000-8000-00000000001f',
    scope: missionScope,
    prepared: PREPARED_REF,
    nextRoot: {
      libraryId: '00000000-0000-4000-8000-000000000006',
      rootId: '00000000-0000-4000-8000-000000000019',
      digest: '000000000000000000000000000000000000000000000000000000000000000a',
      format: 'library.root.v1',
    },
    passageRevision: {
      scopeId: STORY_SCOPE_ID,
      revision: {
        documentId: '00000000-0000-4000-8000-000000000018',
        revisionId: '0000000000000000000000000000000000000000000000000000000000000009',
        generation: 1,
      },
    },
    passageMemberVersionId: '00000000-0000-4000-8000-00000000001e',
    ...overrides,
  };
}

function hydrateRow(table, row) {
  const out = { ...row };
  if (table === 'library_preparation') {
    out.status = out.status ?? 'verified';
    out.verifiedReceiptDigest = out.verified_receipt_digest ?? out.verifiedReceiptDigest;
    out.requestCanonical = out.request_canonical ?? out.requestCanonical;
    out.requestDigest = out.request_digest ?? out.requestDigest;
    out.sparseDelta = out.sparse_delta ?? out.sparseDelta;
    out.permitState = out.permit_state ?? out.permitState;
    out.stageId = out.stage_id ?? out.stageId;
    out.resultRefId = out.result_ref_id ?? out.resultRefId;
    out.resultDigest = out.result_digest ?? out.resultDigest;
    out.bodyRefId = out.body_ref_id ?? out.bodyRefId;
    out.bodyDigest = out.body_digest ?? out.bodyDigest;
    out.sealId = out.seal_id ?? out.sealId;
    out.scopeId = out.scope_id ?? out.scopeId;
    out.namespaceDigest = out.namespace_digest ?? out.namespaceDigest;
    out.reservedRootId = out.reserved_root_id ?? out.reservedRootId;
    out.reservedPassageSlotId = out.reserved_passage_slot_id ?? out.reservedPassageSlotId;
    out.reservedPassageMemberVersionId =
      out.reserved_passage_member_version_id ?? out.reservedPassageMemberVersionId;
    out.attemptCount = out.attempt_count ?? out.attemptCount;
  }
  if (table === 'library_adoption') {
    out.preparationId = out.preparation_id ?? out.preparationId;
    out.receiptId = out.receipt_id ?? out.receiptId;
    out.receiptDigest = out.receipt_digest ?? out.receiptDigest;
    out.admittedLibraryId = out.admitted_library_id ?? out.admittedLibraryId;
    out.admittedOrdinal = out.admitted_ordinal ?? out.admittedOrdinal;
    out.admittedRootId = out.admitted_root_id ?? out.admittedRootId;
    out.passageLibraryId = out.passage_library_id ?? out.passageLibraryId;
    out.passageSlotId = out.passage_slot_id ?? out.passageSlotId;
    out.passageMemberVersionId = out.passage_member_version_id ?? out.passageMemberVersionId;
    out.stageId = out.stage_id ?? out.stageId;
  }
  if (table === 'library_stage') {
    out.state = out.state ?? 'sealed';
    out.storyScopeId = out.story_scope_id ?? out.storyScopeId;
    out.missionId = out.mission_id ?? out.missionId;
    out.pendingInvocationId = out.pending_invocation_id ?? out.pendingInvocationId;
    out.capturedGrantTuples = out.captured_grant_tuples ?? out.capturedGrantTuples;
  }
  if (table === 'library_root') {
    out.libraryId = out.library_id ?? out.libraryId;
    out.parentOrdinal = out.parent_ordinal ?? out.parentOrdinal;
    out.parentId = out.parent_id ?? out.parentId;
    out.memberCount = out.member_count ?? out.memberCount;
    out.deltaMetadata = out.delta_metadata ?? out.deltaMetadata;
  }
  if (table === 'library_scope') {
    out.namespaceDescriptor = out.namespace_descriptor ?? out.namespaceDescriptor;
    out.namespaceDigest = out.namespace_digest ?? out.namespaceDigest;
    out.reservationIntentId = out.reservation_intent_id ?? out.reservationIntentId;
    out.deploymentId = out.deployment_id ?? out.deploymentId;
  }
  if (table === 'library_active_artifact') {
    out.stageId = out.stage_id ?? out.stageId;
    out.artifactId = out.artifact_id ?? out.artifactId;
    out.versionId = out.version_id ?? out.versionId;
    out.targetPath = out.target_path ?? out.targetPath;
    out.targetSlotId = out.target_slot_id ?? out.targetSlotId;
  }
  if (table === 'library_artifact_version') {
    out.stageId = out.stage_id ?? out.stageId;
    out.artifactId = out.artifact_id ?? out.artifactId;
    out.versionId = out.version_id ?? out.versionId;
    out.scopeId = out.scope_id ?? out.scopeId;
    out.documentId = out.document_id ?? out.documentId;
    out.revisionId = out.revision_id ?? out.revisionId;
    out.targetPath = out.target_path ?? out.targetPath;
    out.creatingInvocationId = out.creating_invocation_id ?? out.creatingInvocationId;
  }
  if (table === 'library_seal') {
    out.stageId = out.stage_id ?? out.stageId;
    out.bodyRefId = out.body_ref_id ?? out.bodyRefId;
    out.bodyDigest = out.body_digest ?? out.bodyDigest;
    out.selectedArtifactVersions = out.selected_artifact_versions ?? out.selectedArtifactVersions;
    out.capturedGrantTuples = out.captured_grant_tuples ?? out.capturedGrantTuples;
  }
  if (table === 'library_member_version') {
    out.libraryId = out.library_id ?? out.libraryId;
    out.slotId = out.slot_id ?? out.slotId;
    out.scopeId = out.scope_id ?? out.scopeId;
    out.documentId = out.document_id ?? out.documentId;
    out.revisionId = out.revision_id ?? out.revisionId;
  }
  return out;
}

function tableNameFromSql(sql) {
  const insert = sql.match(/insert\s+into\s+"([^"]+)"/i);
  if (insert) return insert[1];
  const from = sql.match(/from\s+"([^"]+)"/i);
  if (from) return from[1];
  const update = sql.match(/update\s+"([^"]+)"/i);
  if (update) return update[1];
  return null;
}

function parseInsert(sql, values) {
  const columnMatch = sql.match(/\(([^)]+)\)\s*values\s*\(/i);
  if (!columnMatch) return null;
  const columns = columnMatch[1]
    .split(',')
    .map((part) => part.trim().replace(/^"|"$/g, ''));
  const row = {};
  for (let i = 0; i < columns.length; i += 1) {
    row[columns[i]] = values[i];
  }
  return row;
}

function rowMatchesWhere(row, sql, values) {
  const clauses = [...sql.matchAll(/"([^"]+)"\s*=\s*\$(\d+)/g)];
  for (const [, column, indexText] of clauses) {
    const index = Number(indexText) - 1;
    const expected = values[index];
    const field = column.includes('.') ? column.split('.').pop() : column;
    const snake = field.replace(/[A-Z]/g, (ch) => `_${ch.toLowerCase()}`);
    const actual = row[field] ?? row[snake];
    if (String(actual) !== String(expected)) {
      return false;
    }
  }
  return true;
}

function parseSelectColumnTokens(sql) {
  const match = sql.match(/\bselect\s+(.*?)\s+from\s+/is);
  if (!match) {
    return [];
  }
  const fragment = match[1].trim();
  const tokens = [];
  let current = '';
  let inQuote = false;
  for (let i = 0; i < fragment.length; i += 1) {
    const ch = fragment[i];
    if (ch === '"') {
      inQuote = !inQuote;
      current += ch;
      continue;
    }
    if (ch === ',' && !inQuote) {
      tokens.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) {
    tokens.push(current.trim());
  }
  return tokens;
}

function columnKeyFromSelectToken(token) {
  const alias = token.match(/\bas\s+"([^"]+)"/i);
  if (alias) {
    return alias[1];
  }
  const quoted = token.match(/"([^"]+)"\s*$/);
  if (quoted) {
    const parts = quoted[1].split('.');
    return parts[parts.length - 1];
  }
  return token.replace(/"/g, '').split('.').pop();
}

function cellForSelectColumn(row, token) {
  const key = columnKeyFromSelectToken(token);
  if (key in row) {
    return row[key];
  }
  const camel = key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
  if (camel in row) {
    return row[camel];
  }
  if (key === 'count' && 'count' in row) {
    return row.count;
  }
  return null;
}

function rowsToPgArrays(sql, table, rows) {
  const tokens = parseSelectColumnTokens(sql);
  if (tokens.length === 0) {
    return rows;
  }
  return rows.map((row) => {
    const hydrated = Array.isArray(row) ? row : hydrateRow(table, row);
    if (Array.isArray(hydrated)) {
      return hydrated;
    }
    return tokens.map((token) => cellForSelectColumn(hydrated, token));
  });
}

function createSqlStore(initial) {
  const committed = structuredClone(initial);
  let active = committed;
  return {
    get committed() {
      return committed;
    },
    rootCount() {
      return (active.library_root ?? []).length;
    },
    beginTransaction() {
      active = structuredClone(committed);
    },
    commitTransaction() {
      for (const key of Object.keys(committed)) {
        delete committed[key];
      }
      Object.assign(committed, structuredClone(active));
    },
    rollbackTransaction() {
      active = committed;
    },
    snapshot() {
      return structuredClone(committed);
    },
    restore(snapshot) {
      for (const key of Object.keys(committed)) {
        delete committed[key];
      }
      Object.assign(committed, structuredClone(snapshot));
      active = committed;
    },
    execute(sql, values, { writable }) {
      const upper = sql.trim().toUpperCase();
      if (upper === 'BEGIN' || upper.startsWith('BEGIN')) {
        return { rows: [], rowCount: 0, command: 'BEGIN' };
      }
      if (upper === 'COMMIT' || upper === 'ROLLBACK' || upper.startsWith('COMMIT')) {
        return { rows: [], rowCount: 0, command: upper.split(/\s/)[0] };
      }
      if (upper.startsWith('SET ') || upper.startsWith('RESET ')) {
        return { rows: [], rowCount: 0 };
      }

      const table = tableNameFromSql(sql);
      if (table === null) {
        return { rows: [], rowCount: 0, fields: [] };
      }
      if (!active[table]) {
        active[table] = [];
      }

      if (upper.startsWith('INSERT')) {
        if (!writable) {
          throw new LibraryError('conflict');
        }
        const row = parseInsert(sql, values);
        if (row) {
          active[table].push(row);
        }
        return { rows: [], rowCount: 1, fields: [] };
      }

      if (upper.startsWith('UPDATE')) {
        if (!writable) {
          throw new LibraryError('conflict');
        }
        const rows = active[table].filter((row) => rowMatchesWhere(row, sql, values));
        for (const row of rows) {
          for (const [col, idx] of [...sql.matchAll(/"([^"]+)"\s*=\s*\$(\d+)/g)].map((m) => [
            m[1],
            Number(m[2]) - 1,
          ])) {
            if (sql.includes(`set`) && sql.includes(`"${col}"`)) {
              row[col] = values[idx];
            }
          }
          const setState = sql.match(/"state"\s*=\s*\$(\d+)/);
          if (setState) {
            row.state = values[Number(setState[1]) - 1];
          }
        }
        return { rows: [], rowCount: rows.length, fields: [] };
      }

      if (upper.startsWith('SELECT')) {
        if (table === 'library_active_artifact' && values.length >= 2) {
          const direct = active.library_active_artifact?.find(
            (row) =>
              String(row.stage_id ?? row.stageId) === String(values[0]) &&
              String(row.artifact_id ?? row.artifactId) === String(values[1]),
          );
          if (direct !== undefined) {
            return {
              rows: [hydrateRow(table, direct)],
              rowCount: 1,
              fields: [],
            };
          }
        }
        if (table === 'library_artifact_version' && values.length >= 3) {
          const direct = active.library_artifact_version?.find(
            (row) =>
              String(row.stage_id ?? row.stageId) === String(values[0]) &&
              String(row.artifact_id ?? row.artifactId) === String(values[1]) &&
              String(row.version_id ?? row.versionId) === String(values[2]),
          );
          if (direct !== undefined) {
            return {
              rows: [hydrateRow(table, direct)],
              rowCount: 1,
              fields: [],
            };
          }
        }
        if (table === 'library_seal' && values[0] !== undefined) {
          const direct = active.library_seal?.find(
            (row) => String(row.stage_id ?? row.stageId) === String(values[0]),
          );
          if (direct !== undefined) {
            return {
              rows: [hydrateRow(table, direct)],
              rowCount: 1,
              fields: [],
            };
          }
        }
        if (table === 'library_scope' && values[0] !== undefined) {
          const direct = active.library_scope?.find((row) => String(row.id) === String(values[0]));
          if (direct !== undefined) {
            return {
              rows: [hydrateRow(table, direct)],
              rowCount: 1,
              fields: [],
            };
          }
        }
        if (table === 'library_preparation' && values[0] !== undefined) {
          const direct = active.library_preparation?.find((row) => String(row.id) === String(values[0]));
          if (direct !== undefined) {
            return {
              rows: [hydrateRow(table, direct)],
              rowCount: 1,
              fields: [],
            };
          }
        }
        if (table === 'library_root' && values.length >= 2) {
          const direct =
            values.length >= 3
              ? active.library_root?.find(
                  (row) =>
                    String(row.library_id ?? row.libraryId) === String(values[0]) &&
                    String(row.ordinal) === String(values[1]) &&
                    String(row.id) === String(values[2]),
                )
              : active.library_root?.find(
                  (row) =>
                    String(row.library_id ?? row.libraryId) === String(values[0]) &&
                    String(row.id) === String(values[1]),
                );
          if (direct !== undefined) {
            return {
              rows: [hydrateRow(table, direct)],
              rowCount: 1,
              fields: [],
            };
          }
        }
        if (table === 'library_stage' && values[0] !== undefined) {
          const direct = active.library_stage?.find((row) => String(row.id) === String(values[0]));
          if (direct !== undefined) {
            return {
              rows: [hydrateRow(table, direct)],
              rowCount: 1,
              fields: [],
            };
          }
        }
        if (table === 'library_member_version' && values.length >= 3) {
          const direct = active.library_member_version?.find(
            (row) =>
              String(row.library_id ?? row.libraryId) === String(values[0]) &&
              String(row.slot_id ?? row.slotId) === String(values[1]) &&
              String(row.id) === String(values[2]),
          );
          if (direct !== undefined) {
            return {
              rows: [hydrateRow(table, direct)],
              rowCount: 1,
              fields: [],
            };
          }
        }
        if (table === 'library_adoption' && values.length >= 2) {
          const direct = active.library_adoption?.find(
            (row) =>
              String(row.receipt_id ?? row.receiptId) === String(values[0]) &&
              String(row.receipt_digest ?? row.receiptDigest) === String(values[1]),
          );
          if (direct !== undefined) {
            return {
              rows: [hydrateRow(table, direct)],
              rowCount: 1,
              fields: [],
            };
          }
        }
        const rows = active[table].filter((row) => rowMatchesWhere(row, sql, values));
        if (sql.includes('count(') || sql.includes('COUNT(')) {
          return {
            rows: [{ count: String(rows.length) }],
            rowCount: 1,
            fields: [{ name: 'count' }],
          };
        }
        if (sql.includes('.id"') && rows.length === 0) {
          const partial = active[table].filter((row) => {
            const idClause = sql.match(/"id"\s*=\s*\$(\d+)/);
            if (!idClause) return false;
            const idx = Number(idClause[1]) - 1;
            return String(row.id) === String(values[idx]);
          });
          return {
            rows: partial.map((row) => hydrateRow(table, row)),
            rowCount: partial.length,
            fields: [],
          };
        }
        return {
          rows: rows.map((row) => hydrateRow(table, row)),
          rowCount: rows.length,
          fields: [],
        };
      }

      return { rows: [], rowCount: 0, fields: [] };
    },
  };
}

function createRecordingDatabase(store) {
  const pool = {
    connect: async () => {
      const client = {
        async query(textOrConfig, params) {
          const config = typeof textOrConfig === 'object' ? textOrConfig : null;
          const text = config?.text ?? textOrConfig ?? '';
          const values = params ?? config?.values ?? [];
          const result = store.execute(text, values, { writable: true });
          if (config?.rowMode === 'array' && result.rows.length > 0) {
            const table = tableNameFromSql(text);
            result.rows = rowsToPgArrays(text, table, result.rows);
          }
          return result;
        },
        release() {},
      };
      return client;
    },
    on() {
      return pool;
    },
    end: async () => {},
    idleCount: 0,
    waitingCount: 0,
  };

  const db = drizzle(pool, { schema: persistence });
  return {
    rootCount: () => store.rootCount(),
    sqlLog: [],
    async transaction(policy, run) {
      store.beginTransaction();
      const client = await pool.connect();
      const txDb = drizzle(client, { schema: persistence });
      try {
        const result = await txDb.transaction(async (tx) => run(tx));
        if (!policy.readOnly) {
          store.commitTransaction();
        } else {
          store.rollbackTransaction();
        }
        return result;
      } catch (error) {
        store.rollbackTransaction();
        throw error;
      } finally {
        client.release();
      }
    },
    withClient: async () => {
      throw new LibraryError('unavailable');
    },
    checkConnection: async () => {},
    telemetrySnapshot: () => ({}),
    close: async () => {},
    db,
  };
}

function buildGoldenSeed() {
  const metadata = runtimeLoreMetadata();
  const sparseDelta = sparseDeltaPayload();
  const runtimePassageRequest = passageRequest(
    passageCommitmentInput(storyView(), runtimeLoreMetadata),
  );
  const namespaceCommitment = commitmentNamespace({
    deploymentId: '00000000-0000-4000-8000-000000000099',
    endpoint: 'http://127.0.0.1:19000',
    region: 'us-east-1',
    bucket: 'lib-fixture-01',
  });
  return {
    library_scope: [
      {
        id: STORY_SCOPE_ID,
        kind: 'story',
        reservation_intent_id: '00000000-0000-4000-8000-000000000020',
        namespace_descriptor: namespaceCommitment.canonical,
        namespace_digest: namespaceCommitment.digest,
        deployment_id: '00000000-0000-4000-8000-000000000099',
        bucket: 'lib-fixture-01',
      },
    ],
    library_collection: [
      {
        id: '00000000-0000-4000-8000-000000000006',
        scope_id: STORY_SCOPE_ID,
        kind: 'story',
        campaign_id: '00000000-0000-4000-8000-000000000001',
        owner_id: null,
        reference_purpose: null,
      },
      {
        id: '00000000-0000-4000-8000-0000000000c1',
        scope_id: '00000000-0000-4000-8000-0000000000c3',
        kind: 'reference',
        campaign_id: null,
        owner_id: 'owner',
        reference_purpose: 'world',
      },
    ],
    library_attachment_set: [
      {
        id: '00000000-0000-4000-8000-000000000008',
        story_library_id: '00000000-0000-4000-8000-000000000006',
        digest: '0000000000000000000000000000000000000000000000000000000000000002',
        format: 'library.attachment-set.v1',
        story_attachment_id: '00000000-0000-4000-8000-0000000000c0',
      },
    ],
    library_attachment: [
      {
        set_id: '00000000-0000-4000-8000-000000000008',
        id: '00000000-0000-4000-8000-000000000009',
        alias: 'world',
        purpose: 'world',
        release_id: '00000000-0000-4000-8000-00000000000a',
      },
    ],
    library_release: [
      {
        id: '00000000-0000-4000-8000-00000000000a',
        library_id: '00000000-0000-4000-8000-0000000000c1',
        ordinal: 0,
        root_id: '00000000-0000-4000-8000-0000000000c2',
        label: 'r1',
        eligibility: 'active',
        epoch: 1,
      },
    ],
    library_attachment_grant: [
      {
        set_id: '00000000-0000-4000-8000-000000000008',
        attachment_id: '00000000-0000-4000-8000-000000000009',
        grant_id: '00000000-0000-4000-8000-00000000000b',
        state: 'active',
        epoch: 1,
      },
    ],
    library_stage: [
      {
        id: STAGE_ID,
        mission_id: missionScope.missionId,
        story_scope_id: STORY_SCOPE_ID,
        fence: 1,
        state: 'sealed',
        pending_invocation_id: null,
        captured_grant_tuples: grants,
      },
    ],
    library_root: [
      {
        library_id: '00000000-0000-4000-8000-000000000006',
        ordinal: 1,
        id: '00000000-0000-4000-8000-000000000007',
        digest: '0000000000000000000000000000000000000000000000000000000000000001',
        format: 'library.root.v1',
        parent_ordinal: 0,
        parent_id: '00000000-0000-4000-8000-000000000007',
        member_count: 1,
        delta_metadata: {},
      },
    ],
    library_seal: [
      {
        stage_id: STAGE_ID,
        id: '00000000-0000-4000-8000-000000000015',
        digest: '0000000000000000000000000000000000000000000000000000000000000006',
        fence: 1,
        body_ref_id: '00000000-0000-4000-8000-000000000014',
        body_digest: '0000000000000000000000000000000000000000000000000000000000000005',
        selected_artifact_versions: [
          {
            stageId: STAGE_ID,
            artifactId: '00000000-0000-4000-8000-000000000012',
            versionId: '00000000-0000-4000-8000-000000000013',
          },
        ],
        captured_grant_tuples: grants,
        evidence: [],
      },
    ],
    library_active_artifact: [
      {
        stage_id: STAGE_ID,
        artifact_id: '00000000-0000-4000-8000-000000000012',
        version_id: '00000000-0000-4000-8000-000000000013',
        target_path: null,
        target_slot_id: null,
      },
    ],
    library_artifact_version: [
      {
        stage_id: STAGE_ID,
        artifact_id: '00000000-0000-4000-8000-000000000012',
        version_id: '00000000-0000-4000-8000-000000000013',
        kind: 'candidate',
        target_path: 'lore/𐀀.md',
        scope_id: STORY_SCOPE_ID,
        document_id: '00000000-0000-4000-8000-00000000000e',
        revision_id: '0000000000000000000000000000000000000000000000000000000000000004',
        generation: '1',
        metadata,
        creating_invocation_id: '00000000-0000-4000-8000-000000000088',
      },
    ],
    library_member_version: [
      {
        library_id: '00000000-0000-4000-8000-000000000006',
        slot_id: '00000000-0000-4000-8000-00000000000f',
        ordinal: 1,
        id: '00000000-0000-4000-8000-000000000010',
        scope_id: STORY_SCOPE_ID,
        document_id: '00000000-0000-4000-8000-00000000000e',
        revision_id: '0000000000000000000000000000000000000000000000000000000000000004',
        generation: 1,
        title: 'Lore',
        role: 'lore',
        authority: 'canon',
        visibility: 'storyteller-private',
        provenance: metadata.provenance,
      },
    ],
    library_preparation: [
      {
        stage_id: STAGE_ID,
        id: PREP_ID,
        seal_id: '00000000-0000-4000-8000-000000000015',
        scope_id: STORY_SCOPE_ID,
        namespace_digest: DIGEST.namespace,
        request_canonical: runtimePassageRequest.canonical,
        request_digest: runtimePassageRequest.digest,
        result_ref_id: RESULT_REF.id,
        result_digest: RESULT_REF.digest,
        body_ref_id: '00000000-0000-4000-8000-000000000014',
        body_digest: '0000000000000000000000000000000000000000000000000000000000000005',
        reserved_root_id: '00000000-0000-4000-8000-000000000019',
        reserved_passage_slot_id: '00000000-0000-4000-8000-000000000032',
        reserved_passage_member_version_id: '00000000-0000-4000-8000-00000000001e',
        sparse_delta: sparseDelta,
        status: 'verified',
        verified_receipt_digest: PREPARED_DIGEST_RUNTIME,
        attempt_count: 1,
        permit_state: verifiedPassagePermitState(),
      },
    ],
    library_adoption: [],
  };
}

function buildMissionAuthority(overrides = {}) {
  const view = storyView();
  const selected = [
    {
      stageId: STAGE_ID,
      artifactId: '00000000-0000-4000-8000-000000000012',
      versionId: '00000000-0000-4000-8000-000000000013',
    },
  ];
  const base = {
    checkResult: async () => ({
      scope: missionScope,
      view,
      result: RESULT_REF,
      body: {
        id: '00000000-0000-4000-8000-000000000014',
        digest: '0000000000000000000000000000000000000000000000000000000000000005',
      },
      seal: {
        id: '00000000-0000-4000-8000-000000000015',
        digest: '0000000000000000000000000000000000000000000000000000000000000006',
      },
      outcome: 'fixture-success',
    }),
    lockEligible: async () => ({
      phase: 'result-ready',
      scope: missionScope,
      view,
      grants,
      reservation: {
        scope: missionScope,
        namespace: { storageScopeId: STORY_SCOPE_ID, namespaceDigest: DIGEST.namespace },
      },
      result: RESULT_REF,
    }),
    checkBody: async () => ({
      scope: missionScope,
      view,
      body: {
        id: '00000000-0000-4000-8000-000000000014',
        digest: '0000000000000000000000000000000000000000000000000000000000000005',
      },
      stageId: STAGE_ID,
      sceneId: '00000000-0000-4000-8000-000000000018',
      title: 'Scene',
      paragraphs: ['a\u0000b'],
      selected,
      evidence: [],
    }),
    checkHistoricalAdoption: async () => {
      throw new LibraryError('not-found');
    },
    lockOpening: async () => {
      throw new LibraryError('unavailable');
    },
    lockReference: async () => {
      throw new LibraryError('unavailable');
    },
    checkRead: async () => {
      throw new LibraryError('unavailable');
    },
    lockCustody: async () => {
      throw new LibraryError('unavailable');
    },
    checkConsultations: async () => [],
    lockReleaseControl: async () => {
      throw new LibraryError('unavailable');
    },
    lockAttachmentControl: async () => {
      throw new LibraryError('unavailable');
    },
  };
  return { ...base, ...overrides };
}

function namespaceConfig() {
  return [
    {
      scopeId: STORY_SCOPE_ID,
      deploymentId: '00000000-0000-4000-8000-000000000099',
      endpoint: 'http://127.0.0.1:19000',
      region: 'us-east-1',
      bucket: 'lib-fixture-01',
      credentials: {
        accessKeyId: 'fixture',
        secretAccessKey: 'fixture',
      },
    },
  ];
}

function executorContext() {
  return {
    executorId: 'adoption-contract-executor',
    deadlineEpochMs: Date.now() + 45 * 60 * 1000,
    stoppedExecutors: [],
  };
}

const callerPolicy = {
  name: 'fixture.caller',
  workload: 'worker',
  isolation: 'read committed',
  readOnly: false,
  retry: 'none',
  timeoutMs: 5000,
  statementTimeoutMs: 2000,
  lockTimeoutMs: 1000,
};

describe('PROOF §3.1 adoption commitment vectors', () => {
  it('passage-request matches golden digest and canonical', () => {
    const result = passageRequest(passageCommitmentInput());
    assertCommitment('passage-request', result, CANONICAL.passageRequest, DIGEST.passageRequest);
  });

  it('changing result id alters preparation digest via two codec calls', () => {
    const view = storyView();
    const baseInput = {
      prepId: PREP_ID,
      scope: missionScope,
      view,
      seal: {
        id: '00000000-0000-4000-8000-000000000015',
        digest: '0000000000000000000000000000000000000000000000000000000000000006',
      },
      body: {
        id: '00000000-0000-4000-8000-000000000014',
        digest: '0000000000000000000000000000000000000000000000000000000000000005',
      },
      result: {
        id: '00000000-0000-4000-8000-000000000016',
        digest: '0000000000000000000000000000000000000000000000000000000000000007',
      },
      capturedGrantTuples: grants,
      namespaceDigest: DIGEST.namespace,
      nextRoot: {
        libraryId: '00000000-0000-4000-8000-000000000006',
        rootId: '00000000-0000-4000-8000-000000000019',
        digest: '000000000000000000000000000000000000000000000000000000000000000a',
        format: 'library.root.v1',
      },
      passageRevision: {
        scopeId: STORY_SCOPE_ID,
        revision: {
          documentId: '00000000-0000-4000-8000-000000000018',
          revisionId: '0000000000000000000000000000000000000000000000000000000000000009',
          generation: 1,
        },
      },
      passageMemberVersionId: '00000000-0000-4000-8000-00000000001e',
      members: [
        {
          memberId: '00000000-0000-4000-8000-00000000000f',
          versionId: '00000000-0000-4000-8000-000000000010',
          path: 'lore/𐀀.md',
          scopeId: STORY_SCOPE_ID,
          revision: {
            documentId: '00000000-0000-4000-8000-00000000000e',
            revisionId: '0000000000000000000000000000000000000000000000000000000000000004',
            generation: 1,
          },
          metadata: loreMetadata(view),
          baseVersionId: null,
        },
      ],
    };
    const base = commitmentPreparation(baseInput);
    const mutated = commitmentPreparation({
      ...baseInput,
      result: {
        id: '00000000-0000-4000-8000-0000000000aa',
        digest: '0000000000000000000000000000000000000000000000000000000000000007',
      },
    });
    assert.notEqual(mutated.digest, base.digest);
    assert.notEqual(mutated.digest, DIGEST.prepare);
    assert.equal(base.digest, DIGEST.prepare);
  });

  it('preparation matches golden digest and canonical', () => {
    const view = storyView();
    const result = commitmentPreparation({
      prepId: PREP_ID,
      scope: missionScope,
      view,
      seal: {
        id: '00000000-0000-4000-8000-000000000015',
        digest: '0000000000000000000000000000000000000000000000000000000000000006',
      },
      body: {
        id: '00000000-0000-4000-8000-000000000014',
        digest: '0000000000000000000000000000000000000000000000000000000000000005',
      },
      result: {
        id: '00000000-0000-4000-8000-000000000016',
        digest: '0000000000000000000000000000000000000000000000000000000000000007',
      },
      capturedGrantTuples: grants,
      namespaceDigest: DIGEST.namespace,
      nextRoot: {
        libraryId: '00000000-0000-4000-8000-000000000006',
        rootId: '00000000-0000-4000-8000-000000000019',
        digest: '000000000000000000000000000000000000000000000000000000000000000a',
        format: 'library.root.v1',
      },
      passageRevision: {
        scopeId: STORY_SCOPE_ID,
        revision: {
          documentId: '00000000-0000-4000-8000-000000000018',
          revisionId: '0000000000000000000000000000000000000000000000000000000000000009',
          generation: 1,
        },
      },
      passageMemberVersionId: '00000000-0000-4000-8000-00000000001e',
      members: [
        {
          memberId: '00000000-0000-4000-8000-00000000000f',
          versionId: '00000000-0000-4000-8000-000000000010',
          path: 'lore/𐀀.md',
          scopeId: STORY_SCOPE_ID,
          revision: {
            documentId: '00000000-0000-4000-8000-00000000000e',
            revisionId: '0000000000000000000000000000000000000000000000000000000000000004',
            generation: 1,
          },
          metadata: loreMetadata(view),
          baseVersionId: null,
        },
      ],
    });
    assertCommitment('prepare', result, CANONICAL.prepare, DIGEST.prepare);
  });

  it('adoption matches golden digest and canonical', () => {
    const result = commitmentAdoption(adoptionCommitmentInput());
    assertCommitment('adopt', result, CANONICAL.adopt, DIGEST.adopt);
  });

  it('changing prepared id alters adoption digest via two codec calls', () => {
    const base = commitmentAdoption(adoptionCommitmentInput());
    const mutated = commitmentAdoption(
      adoptionCommitmentInput({
        prepared: {
          id: '00000000-0000-4000-8000-000000000077',
          digest: PREPARED_DIGEST_GOLDEN,
        },
      }),
    );
    assert.notEqual(mutated.digest, base.digest);
    assert.notEqual(mutated.digest, DIGEST.adopt);
    assert.equal(base.digest, DIGEST.adopt);
    assert.equal(base.canonical, CANONICAL.adopt);
  });

  it('changing scene document id alters adoption digest via two codec calls', () => {
    const base = commitmentAdoption(adoptionCommitmentInput());
    const mutated = commitmentAdoption(
      adoptionCommitmentInput({
        passageRevision: {
          scopeId: STORY_SCOPE_ID,
          revision: {
            documentId: '00000000-0000-4000-8000-000000000088',
            revisionId: '0000000000000000000000000000000000000000000000000000000000000009',
            generation: 1,
          },
        },
      }),
    );
    assert.notEqual(mutated.digest, base.digest);
    assert.notEqual(mutated.digest, DIGEST.adopt);
  });

  it('changing receipt id alters adoption digest via two codec calls', () => {
    const base = commitmentAdoption(adoptionCommitmentInput());
    const mutated = commitmentAdoption(
      adoptionCommitmentInput({ receiptId: '00000000-0000-4000-8000-0000000000aa' }),
    );
    assert.notEqual(mutated.digest, base.digest);
    assert.notEqual(mutated.digest, DIGEST.adopt);
  });

  it('changing passage member version id alters adoption digest via two codec calls', () => {
    const base = commitmentAdoption(adoptionCommitmentInput());
    const mutated = commitmentAdoption(
      adoptionCommitmentInput({ passageMemberVersionId: '00000000-0000-4000-8000-000000000099' }),
    );
    assert.notEqual(mutated.digest, base.digest);
    assert.notEqual(mutated.digest, DIGEST.adopt);
  });
});

describe('CONTRACT publication source (adoption)', () => {
  const publicationSource = readFileSync(PUBLICATION_SOURCE, 'utf8');

  it('adoptPrepared uses caller transaction and does not open database.transaction or versioning.create', () => {
    const body = functionBody(publicationSource, 'adoptPrepared');
    assert.match(body, /useCallerTransaction\(tx\)/);
    assert.doesNotMatch(body, /database\.transaction/);
    assert.doesNotMatch(body, /versioning\.create/);
  });

  it('runPassagePreparation reserves requestCanonical before invokePassageDocumentOrigin', () => {
    const body = functionBody(publicationSource, 'runPassagePreparation', { exported: false });
    const reserveIdx = body.indexOf('reservePassagePreparationRow');
    const originIdx = body.indexOf('invokePassageDocumentOrigin');
    assert.ok(reserveIdx >= 0, 'reservePassagePreparationRow present in runPassagePreparation');
    assert.ok(originIdx >= 0, 'invokePassageDocumentOrigin present in runPassagePreparation');
    assert.ok(reserveIdx < originIdx, 'reservation before document origin');
    const assembleSource = readFileSync(PUBLICATION_SOURCE, 'utf8');
    const invokeOriginBody = functionBody(publicationSource, 'invokePassageDocumentOrigin', {
      exported: false,
    });
    assert.ok(invokeOriginBody.includes('versioning.create'), 'passage origin may call versioning.create');
    assert.ok(
      assembleSource.includes('requestCanonical: prCommitment.canonical'),
      'requestCanonical persist present in publication source',
    );
  });

  it('readAdoption does not call adoptPrepared', () => {
    const body = functionBody(publicationSource, 'readAdoption');
    assert.doesNotMatch(body, /adoptPrepared/);
    assert.match(body, /checkHistoricalAdoption/);
  });
});

describe('public factory surface', () => {
  it('createLibraryService is exported from server index without makeWorkbench', () => {
    const indexSource = readFileSync(INDEX_SOURCE, 'utf8');
    assert.match(indexSource, /export \{ createLibraryService \}/);
    assert.doesNotMatch(indexSource, /makeWorkbench/);
    assert.doesNotMatch(indexSource, /makePublication/);
    const serviceSource = readFileSync(SERVICE_SOURCE, 'utf8');
    assert.match(serviceSource, /export function createLibraryService/);
  });

  it('public factory exposes publication.adoptPrepared', () => {
    const store = createSqlStore(buildGoldenSeed());
    const database = createRecordingDatabase(store);
    const service = createLibraryService({
      database,
      authority: buildMissionAuthority(),
      namespaces: namespaceConfig(),
      executor: executorContext(),
    });
    assert.equal(typeof service.publication.adoptPrepared, 'function');
    assert.equal(typeof service.publication.readAdoption, 'function');
  });
});

describe('adoptPrepared through public publication (recording store)', () => {
  it('forced throw after adoption start leaves zero extra roots committed', async () => {
    const store = createSqlStore(buildGoldenSeed());
    const database = createRecordingDatabase(store);
    const service = createLibraryService({
      database,
      authority: buildMissionAuthority(),
      namespaces: namespaceConfig(),
      executor: executorContext(),
    });
    const before = store.rootCount();
    await assert.rejects(
      () =>
        database.transaction(callerPolicy, async (tx) => {
          await service.publication.adoptPrepared(
            tx,
            { scope: missionScope, result: RESULT_REF },
            PREPARED_REF_RUNTIME,
          );
          throw new Error('fixture caller rollback');
        }),
      (error) => error instanceof Error && error.message === 'fixture caller rollback',
    );
    assert.equal(store.rootCount(), before);
  });

  it('second adoptPrepared with same prepared ref replays receipt without second root', async () => {
    const store = createSqlStore(buildGoldenSeed());
    const database = createRecordingDatabase(store);
    const service = createLibraryService({
      database,
      authority: buildMissionAuthority(),
      namespaces: namespaceConfig(),
      executor: executorContext(),
    });
    const input = { scope: missionScope, result: RESULT_REF };
  let first;
    let second;
    await database.transaction(callerPolicy, async (tx) => {
      first = await service.publication.adoptPrepared(tx, input, PREPARED_REF_RUNTIME);
    });
    await database.transaction(callerPolicy, async (tx) => {
      second = await service.publication.adoptPrepared(tx, input, PREPARED_REF_RUNTIME);
    });
    assert.equal(first.receipt.id, second.receipt.id);
    const adopted = store.committed.library_root.find(
      (row) => row.id === '00000000-0000-4000-8000-000000000019',
    );
    assert.equal(adopted.member_count, 3);
    for (const [slot, version] of [
      ['00000000-0000-4000-8000-000000000032', '00000000-0000-4000-8000-00000000001e'],
    ]) {
      assert.ok(
        store.committed.library_member_version.some(
          (row) => row.slot_id === slot && row.id === version && row.ordinal === 2,
        ),
      );
    }
    assert.ok(
      store.committed.library_member_slot.some(
        (row) =>
          row.id === '00000000-0000-4000-8000-000000000032' &&
          row.path === 'scenes/00000000-0000-4000-8000-000000000018.json',
      ),
    );
    assert.equal(first.receipt.digest, second.receipt.digest);
    assert.equal(
      store.committed.library_root.filter(
        (row) => row.id === '00000000-0000-4000-8000-000000000019',
      ).length,
      1,
    );
  });
});

const NONTRIVIAL_REVISION = createHash('sha256').update('lib-e1-r01-adopted-passage-revision').digest('hex');

describe('readAdoption through public service', () => {
  function historicalBinding(view, receipt, revisionId) {
    return {
      scope: missionScope,
      result: RESULT_REF,
      prepared: PREPARED_REF,
      sceneId: '00000000-0000-4000-8000-000000000018',
      view,
      passage: {
        storageScopeId: STORY_SCOPE_ID,
        revision: {
          documentId: '00000000-0000-4000-8000-000000000018',
          revisionId,
          generation: 1,
        },
      },
      passageHandle: {
        view,
        memberVersionId: '00000000-0000-4000-8000-00000000001e',
      },
      receipt,
    };
  }

  async function readAdoptionWith({ storedRevisionId, bindingRevisionId = storedRevisionId }) {
    const store = createSqlStore({ library_adoption: [], library_root: [], library_member_version: [] });
    const nextRoot = {
      libraryId: '00000000-0000-4000-8000-000000000006',
      rootId: '00000000-0000-4000-8000-000000000019',
      digest: '000000000000000000000000000000000000000000000000000000000000000a',
      format: 'library.root.v1',
    };
    const view = { ...storyView(), storyRoot: nextRoot };
    const receipt = {
      id: '00000000-0000-4000-8000-00000000001f',
      digest: commitmentAdoption(
        adoptionCommitmentInput({
          passageRevision: {
            scopeId: STORY_SCOPE_ID,
            revision: {
              documentId: '00000000-0000-4000-8000-000000000018',
              revisionId: bindingRevisionId,
              generation: 1,
            },
          },
        }),
      ).digest,
    };
    store.committed.library_root.push({
      library_id: nextRoot.libraryId,
      ordinal: 2,
      id: nextRoot.rootId,
      digest: nextRoot.digest,
      format: nextRoot.format,
      parent_ordinal: 1,
      parent_id: '00000000-0000-4000-8000-000000000007',
      member_count: 2,
      delta_metadata: {},
    });
    store.committed.library_adoption = [
      {
        stage_id: STAGE_ID,
        receipt_id: receipt.id,
        receipt_digest: receipt.digest,
        preparation_id: PREP_ID,
        admitted_library_id: nextRoot.libraryId,
        admitted_ordinal: 2,
        admitted_root_id: nextRoot.rootId,
        passage_library_id: nextRoot.libraryId,
        passage_slot_id: '00000000-0000-4000-8000-000000000032',
        passage_member_version_id: '00000000-0000-4000-8000-00000000001e',
      },
    ];
    store.committed.library_member_slot = [
      {
        library_id: nextRoot.libraryId,
        id: '00000000-0000-4000-8000-000000000032',
        scope_id: STORY_SCOPE_ID,
        document_id: '00000000-0000-4000-8000-000000000018',
        path: 'passage/00000000-0000-4000-8000-000000000018.md',
        born_ordinal: 2,
      },
    ];
    store.committed.library_member_version.push({
      library_id: nextRoot.libraryId,
      slot_id: '00000000-0000-4000-8000-000000000032',
      ordinal: 2,
      id: '00000000-0000-4000-8000-00000000001e',
      scope_id: STORY_SCOPE_ID,
      document_id: '00000000-0000-4000-8000-000000000018',
      revision_id: storedRevisionId,
      generation: 1,
      title: 'Scene',
      role: 'source-passage',
      authority: 'canon',
      visibility: 'player-known',
      provenance: [{ kind: 'reserved-scene', sceneId: '00000000-0000-4000-8000-000000000018' }],
    });
    const database = createRecordingDatabase(store);
    const service = createLibraryService({
      database,
      authority: buildMissionAuthority({
        checkHistoricalAdoption: async () => historicalBinding(view, receipt, bindingRevisionId),
      }),
      namespaces: namespaceConfig(),
      executor: executorContext(),
    });
    const result = await service.publication.readAdoption({
      scope: missionScope,
      result: RESULT_REF,
      prepared: PREPARED_REF,
    });
    return { result, receipt, nextRoot };
  }

  // The recording store replays supplied rows; it does NOT enforce the SQL CHECK constraints
  // (library_member_version_revision_id_sha256). Real SQL enforcement is native proof (LIB-E1-12, NOT RUN).
  it('returns historical binding when adoption rows match', async () => {
    const { result, receipt, nextRoot } = await readAdoptionWith({ storedRevisionId: NONTRIVIAL_REVISION });
    assert.equal(result.receipt.id, receipt.id);
    assert.equal(result.receipt.digest, receipt.digest);
    assert.equal(result.view.storyRoot.rootId, nextRoot.rootId);
    assert.equal(result.passage.revision.revisionId, NONTRIVIAL_REVISION);
  });

  it('preserves the exact stored digest into the historical passage revision (no UUID reshaping)', async () => {
    const { result } = await readAdoptionWith({ storedRevisionId: NONTRIVIAL_REVISION });
    assert.strictEqual(result.passage.revision.revisionId, NONTRIVIAL_REVISION);
    assert.match(result.passage.revision.revisionId, /^[0-9a-f]{64}$/);
  });

  for (const [label, bad] of [
    ['UUID-shaped', '00000000-0000-4000-8000-00000000000e'],
    ['63 characters', NONTRIVIAL_REVISION.slice(1)],
    ['65 characters', `${NONTRIVIAL_REVISION}a`],
    ['uppercase hex', NONTRIVIAL_REVISION.toUpperCase()],
  ]) {
    it(`refuses a stored ${label} revision_id instead of reshaping it`, async () => {
      await assert.rejects(
        readAdoptionWith({ storedRevisionId: bad, bindingRevisionId: NONTRIVIAL_REVISION }),
        (error) => error?.name === 'ZodError' && /revisionId/.test(JSON.stringify(error.issues)),
      );
    });
  }

  it('conflicts when the stored digest differs from the binding digest', async () => {
    await assert.rejects(
      readAdoptionWith({
        storedRevisionId: NONTRIVIAL_REVISION,
        bindingRevisionId: createHash('sha256').update('other-revision').digest('hex'),
      }),
      (error) => error instanceof LibraryError && error.code === 'conflict',
    );
  });

  it('throws conflict when prepared ref does not match historical binding', async () => {
    const store = createSqlStore({ library_adoption: [], library_root: [] });
    const database = createRecordingDatabase(store);
    const receipt = { id: '00000000-0000-4000-8000-00000000001f', digest: DIGEST.adopt };
    const view = storyView();
    const service = createLibraryService({
      database,
      authority: buildMissionAuthority({
        checkHistoricalAdoption: async () => ({
          ...historicalBinding(view, receipt),
          prepared: {
            id: PREP_ID,
            digest: 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
          },
        }),
      }),
      namespaces: namespaceConfig(),
      executor: executorContext(),
    });
    await assert.rejects(
      () =>
        service.publication.readAdoption({
          scope: missionScope,
          result: RESULT_REF,
          prepared: PREPARED_REF,
        }),
      (error) => error instanceof LibraryError && error.code === 'conflict',
    );
  });
});

describe('LIB-E1-12 boundary', () => {
  it('native caller rollback, two sessions, and lost ACK remain deferred — not marked passed', () => {
    const moduleSource = readFileSync(fileURLToPath(import.meta.url), 'utf8');
    assert.match(moduleSource, /LIB-E1-12/);
    assert.match(
      moduleSource,
      /native caller rollback, two sessions, and lost ACK remain deferred/,
    );
    assert.doesNotMatch(moduleSource, /\bnative PASS\b/i);
    for (const scope of LIB_E12_DEFERRED_PROOF) {
      assert.match(moduleSource, new RegExp(scope.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
  });
});