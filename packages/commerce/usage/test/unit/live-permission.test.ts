import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  associationsEqual,
  openingMatchesInitialization,
  rootPermissionConsumed,
  transportAssociationRefusal,
} from '../../src/live-permission.js';
import {
  admissionDigest,
  admissionDigestPayload,
  admissionSchema,
  canonicalDigest,
} from '../../src/schemas.js';

const BASE_ADMISSION = {
  version: 1 as const,
  taskNamespace: 'story-play',
  taskId: 'task-1',
  accountId: '00000000-0000-4000-8000-000000000001',
  laneId: '00000000-0000-4000-8000-000000000002',
  actorId: 'actor-1',
  beneficiaryUserId: 'user-1',
  purpose: 'initialization',
  storyId: 'story-1',
  capability: 'play',
  routeId: 'route-a',
  routeVersion: 'v1',
  providerId: 'provider-a',
  modelId: 'model-a',
  priceDigest:
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  scopeRevisions: [],
  executionInvocationId: '00000000-0000-4000-8000-000000000003',
  capMicrousd: '1000',
  maxPhysicalDispatches: 1,
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const PERMISSION_ID = '00000000-0000-4000-8000-000000000010';
const PERMISSION_DIGEST =
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

describe('live permission admission digest', () => {
  it('preserves scripted digest when association is absent', () => {
    const parsed = admissionSchema.parse(BASE_ADMISSION);
    assert.equal(admissionDigest(parsed), canonicalDigest(BASE_ADMISSION));
    assert.equal(admissionDigestPayload(parsed).livePermissionId, undefined);
  });

  it('rejects partial live permission association at parse', () => {
    assert.equal(
      admissionSchema.safeParse({
        ...BASE_ADMISSION,
        livePermissionId: PERMISSION_ID,
      }).success,
      false,
    );
  });

  it('includes association fields in digest when present', () => {
    const withAssociation = admissionSchema.parse({
      ...BASE_ADMISSION,
      livePermissionId: PERMISSION_ID,
      livePermissionDigest: PERMISSION_DIGEST,
      liveMissionKey: 'mission-key',
    });
    const digest = admissionDigest(withAssociation);
    assert.notEqual(digest, canonicalDigest(BASE_ADMISSION));
    const payload = admissionDigestPayload(withAssociation);
    assert.equal(payload.livePermissionId, PERMISSION_ID);
    assert.equal(payload.livePermissionDigest, PERMISSION_DIGEST);
    assert.equal(payload.liveMissionKey, 'mission-key');
  });
});

describe('live permission consumption rules', () => {
  it('accepts unbound live transport when authority is unbound', () => {
    assert.equal(transportAssociationRefusal('live', undefined), undefined);
    assert.equal(
      transportAssociationRefusal('live', undefined, undefined),
      undefined,
    );
  });

  it('requires admission association when authority carries one', () => {
    const association = {
      livePermissionId: PERMISSION_ID,
      livePermissionDigest: PERMISSION_DIGEST,
      liveMissionKey: 'k',
    };
    assert.equal(
      transportAssociationRefusal('live', undefined, association),
      'live_permission_association_required',
    );
  });

  it('rejects bound admission when authority is sponsorship-only', () => {
    assert.equal(
      transportAssociationRefusal('live', {
        livePermissionId: PERMISSION_ID,
        livePermissionDigest: PERMISSION_DIGEST,
        liveMissionKey: 'k',
      }),
      'live_permission_association_mismatch',
    );
  });

  it('forbids association on scripted transport', () => {
    assert.equal(
      transportAssociationRefusal('scripted', {
        livePermissionId: PERMISSION_ID,
        livePermissionDigest: PERMISSION_DIGEST,
        liveMissionKey: 'k',
      }),
      'live_permission_association_forbidden',
    );
    assert.equal(transportAssociationRefusal('scripted', undefined), undefined);
  });

  it('consumes root permissions when any operation already exists', () => {
    assert.equal(rootPermissionConsumed('initialization', 0), undefined);
    assert.equal(
      rootPermissionConsumed('initialization', 1),
      'live_permission_consumed',
    );
    assert.equal(
      rootPermissionConsumed('continuation', 2),
      'live_permission_consumed',
    );
    assert.equal(rootPermissionConsumed('opening', 1), undefined);
  });

  it('matches opening facts to cleared initialization', () => {
    const association = {
      livePermissionId: PERMISSION_ID,
      livePermissionDigest: PERMISSION_DIGEST,
      liveMissionKey: 'launch-cmd',
    };
    const admission = admissionSchema.parse({
      ...BASE_ADMISSION,
      purpose: 'opening',
      ...association,
    });
    const initialization = {
      id: '00000000-0000-4000-8000-000000000099',
      taskNamespace: 'other',
      taskId: 'init-task',
      accountId: admission.accountId,
      laneId: admission.laneId,
      actorId: admission.actorId,
      beneficiaryUserId: admission.beneficiaryUserId,
      purpose: 'initialization',
      storyId: admission.storyId,
      capability: admission.capability,
      routeId: admission.routeId,
      routeVersion: admission.routeVersion,
      providerId: admission.providerId,
      modelId: admission.modelId,
      priceDigest: admission.priceDigest,
      admissionDigest:
        'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
      scopeRevisions: [],
      executionBinding: {},
      capMicrousd: 1n,
      maxPhysicalDispatches: 1,
      expiresAt: admission.expiresAt,
      createdAt: admission.expiresAt,
      closedToNewAt: admission.expiresAt,
      closeReason: 'done',
      closeDigest:
        'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
      runBindingVersion: null,
      runNamespace: null,
      runWorkflowId: null,
      runId: null,
      runBoundAt: null,
      livePermissionId: association.livePermissionId,
      livePermissionDigest: association.livePermissionDigest,
      liveMissionKey: association.liveMissionKey,
    };
    assert.equal(
      openingMatchesInitialization(admission, association, initialization),
      true,
    );
    assert.equal(associationsEqual(association, association), true);
    assert.equal(
      associationsEqual(association, {
        ...association,
        liveMissionKey: 'other',
      }),
      false,
    );
  });
});
