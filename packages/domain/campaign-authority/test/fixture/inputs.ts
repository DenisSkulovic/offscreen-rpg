/* TEST-ONLY shared scenario input builders (D04-E1-18.T01 corrective). Pure, deterministic, no IO, never imported by core.
   Everything derivable from the seed manifest is derived here; everything that only exists after a database write
   (campaign/mission ids, rootId, Binding) is NOT invented: it is accepted as an explicit, checked parameter or refused with
   the typed CampaignAuthorityFailure 'refused-shape'. Origins are process-local WeakMap identities (origin.ts), so they
   must be built INSIDE the process that owns the registry (the controlled child), never serialized. */
import { isUuidV4, parseDecision, parseOpening, requestCanonical } from '@offscreen/campaign-contracts/narrative-campaign';
import type { DecisionV1, OpeningV1, UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import { fail } from '../../dist/server/errors.js';
import type { Binding, Deadline, OwnerId } from '../../dist/server/ports.js';
import type { Scope } from '../../dist/server/tuples.js';
import type { OperationRef } from '../../dist/server/opening-driver.js';
import type { ChildHandle, Origin, OriginRegistry, RecoveryPurpose } from './origin.js';
import type { FixtureManifest, OwnerLabel } from './seed.js';
import { requireAllowed } from './seed.js';

/** Closed fixture profile selector accepted by selectProfile (codec.ts SEED.profile). */
const FIXTURE_PROFILE = 'fixture-neutral';
/** Fixed deterministic prompt (opening prompt variant; the prepared preset needs a catalogue D tuple not in the manifest). */
const FIXTURE_PROMPT = 'Fixture opening: a harbor town at dusk.';

const ownerOf = (seed: FixtureManifest, owner: OwnerLabel | string): { readonly label: OwnerLabel; readonly ownerId: string } => {
  for (const label of ['A', 'B'] as const) {
    const o = seed.owners[label];
    if (owner === label || owner === o.ownerId) return { label, ownerId: o.ownerId };
  }
  return fail('refused-shape');
};

/**
 * Canonical prompt opening for a seeded owner; the key must be a UUIDv4 listed as an `opening` entry for THAT owner in
 * the manifest allowlist. The result is proven to round-trip through the real strict parseOpening/requestCanonical.
 */
export function openingCommand(seed: FixtureManifest, owner: OwnerLabel | string, clientKey: string): OpeningV1 {
  const { ownerId } = ownerOf(seed, owner);
  if (!isUuidV4(clientKey)) return fail('refused-shape');
  requireAllowed(seed, ownerId, clientKey, 'opening'); // typed refusal: foreign owner / key / kind
  const command: OpeningV1 = {
    kind: 'opening.v1', clientOperationId: clientKey as UUID,
    source: { kind: 'prompt', prompt: FIXTURE_PROMPT }, hints: { storytellerProfile: FIXTURE_PROFILE },
  };
  const parsed = parseOpening(command);
  if (parsed === null || requestCanonical(parsed) === null) return fail('refused-shape');
  return parsed;
}

/** The stored current offer of an admitted scene, as read by the caller (ids only; nothing is assumed). */
export type StoredOffer = {
  readonly campaignId: UUID; readonly sequence: number; readonly sceneId: UUID; readonly offerId: UUID;
  readonly choiceIds: readonly UUID[];
};

/**
 * Decision for one of the stored offer's choices. `clientKey` must be an allowlisted `decision` key of the owner, and the
 * choice must belong to the stored offer (never a guessed id). Parsed by the real strict parseDecision.
 */
export function decisionCommand(seed: FixtureManifest, owner: OwnerLabel | string, clientKey: string, offer: StoredOffer, choiceId: string): DecisionV1 {
  const { ownerId } = ownerOf(seed, owner);
  if (!isUuidV4(clientKey) || !offer.choiceIds.includes(choiceId as UUID)) return fail('refused-shape');
  requireAllowed(seed, ownerId, clientKey, 'decision');
  const parsed = parseDecision({
    kind: 'decision.v1', clientOperationId: clientKey, campaignId: offer.campaignId, expectedSequence: offer.sequence,
    sceneId: offer.sceneId, offerId: offer.offerId, choiceId,
  });
  return parsed ?? fail('refused-shape');
}

/** Registered driver origin (CUSTODY 4.1: admit/reserveStart/mark/...). */
export function driverOrigin(registry: OriginRegistry, hostId: string): Origin {
  if (!isUuidV4(hostId)) return fail('refused-shape');
  return registry.registerDriver(hostId as UUID);
}

/** Parent observer origin bound to one operation scope (recordLateBind/mark/...). */
export function parentObserverOrigin(registry: OriginRegistry, hostId: string, scope: Scope): Origin {
  if (!isUuidV4(hostId) || !isUuidV4(scope[2])) return fail('refused-shape');
  return registry.registerParentObserver(hostId as UUID, scope);
}

export type ChildOriginParams = {
  readonly hostId: string; readonly role: 'original-execution-child' | 'recovery-child'; readonly scope: Scope;
  readonly subject: string; readonly generation: number; readonly purpose: RecoveryPurpose | 'original-execution';
  readonly handle: ChildHandle; readonly original?: Origin;
};
/** Child origin (original-execution for bind/mark; recovery-child needs a reaped `original`). Held registration => typed refusal. */
export function childOrigin(registry: OriginRegistry, p: ChildOriginParams): Origin {
  if (!isUuidV4(p.hostId) || !isUuidV4(p.scope[2])) return fail('refused-shape');
  if ((p.role === 'original-execution-child') !== (p.purpose === 'original-execution')) return fail('refused-shape');
  const r = registry.registerChild({ ...p, hostId: p.hostId as UUID });
  return r.state === 'registered' ? r.origin : fail('refused-shape');
}

/** Driver OperationRef for an operation of a seeded owner. */
export function operationRef(seed: FixtureManifest, owner: OwnerLabel | string, operationId: string): OperationRef {
  const { ownerId } = ownerOf(seed, owner);
  if (!isUuidV4(operationId)) return fail('refused-shape');
  return { ownerId: ownerId as OwnerId, operationId: operationId as UUID };
}

/** Scope tuple. Campaign and mission ids are database-reserved at opening reservation (selectSetup randomUUID): they are parameters, never derived. */
export function operationScope(seed: FixtureManifest, owner: OwnerLabel | string, ids: { readonly campaignId: string; readonly operationId: string; readonly missionId: string }): Scope {
  const { ownerId } = ownerOf(seed, owner);
  if (![ids.campaignId, ids.operationId, ids.missionId].every(isUuidV4)) return fail('refused-shape');
  return [ownerId, ids.campaignId as UUID, ids.operationId as UUID, ids.missionId as UUID];
}

/**
 * TransitionBase for reserveStart/bind/recordLateBind/mark: { origin, binding, scope, deadline }. The Binding is the live DB
 * read (as opening-driver bindingOf produces); here it is only cross-checked against the scope, never fabricated. The origin
 * must authenticate for `action` against this operation in the supplied registry.
 */
export function transitionBase(
  registry: OriginRegistry, p: { readonly origin: Origin; readonly action: 'reserveStart' | 'bind' | 'recordLateBind' | 'mark'; readonly binding: Binding; readonly scope: Scope; readonly deadline: Deadline },
): { readonly origin: Origin; readonly binding: Binding; readonly scope: Scope; readonly deadline: Deadline } {
  const b = p.binding;
  if (b.operation.ownerId !== p.scope[0] || b.operation.operationId !== p.scope[2]) return fail('refused-shape');
  if (b.campaign !== null && b.campaign.campaignId !== p.scope[1]) return fail('refused-shape');
  if (registry.authenticateOrigin(p.origin, p.scope[2], p.action) === null) return fail('refused-shape');
  return { origin: p.origin, binding: b, scope: p.scope, deadline: p.deadline };
}
