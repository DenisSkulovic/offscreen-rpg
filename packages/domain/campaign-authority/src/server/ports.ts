import type { Sha256, UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import type { Transaction } from '@offscreen/db';
import type { Encoded, Exact } from './codec.js';
import type {
  Adoption, Bind, Capture, D, Dispatch, F, G, GEntry, Handle, Invocation, Mark, OpeningPrepared, Permit, Plan,
  Prepared, Result, Retirement, Scope, Setup, Settlement, Stage, Start, V, Event,
} from './tuples.js';

// Closed trusted component seam (CONSTRUCTION §3). Types only: no factory, no fixture, no constructors.
// Opaque identities and the transaction context are nominal via unique-symbol brands whose symbols are
// not exported, so no caller (and no shape-compatible plain object) can name the key to forge one.

declare const actorBrand: unique symbol;
declare const originBrand: unique symbol;
declare const txContextBrand: unique symbol;

export type OwnerId = string & { readonly __ownerId: never };

/** Opaque object identity issued by the trusted fixture manifest; never JSON, an id or a bearer string. */
export interface Actor { readonly [actorBrand]: true }
/** Opaque object identity of a registered harness/child/observer; never an id, serialized bearer or flag. */
export interface Origin { readonly [originBrand]: true }

export type OriginRole =
  | 'driver'
  | 'original-execution-child'
  | 'recovery-child'
  | 'parent-observer'
  | 'receipt-observer';

export type RegisteredOrigin = { readonly hostId: UUID; readonly scope: Scope; readonly role: OriginRole };

/** Closed action vocabulary (CUSTODY §4.1 table plus admission/read entries). */
export type AuthorityAction =
  | 'admit' | 'reserveStart' | 'bind' | 'recordLateBind' | 'reserveEffect' | 'dispatchEffect' | 'settleEffect'
  | 'closeUndispatched' | 'complete' | 'mark' | 'preparePublication' | 'publish' | 'recoveryPublish'
  | 'recoveryAdmit' | 'reserveRecovery' | 'retireRecovery' | 'consumeRecovery' | 'receiptRead';

export type Permission = {
  readonly ownerId: OwnerId;
  readonly enabled: boolean;
  readonly readAllowed: boolean;
  readonly writeAllowed: boolean;
  readonly epoch: number;
};

/** Trusted-host absolute bound; both clocks must remain positive. */
export type Deadline = { readonly monotonicEndMs: number; readonly wallEndEpochMs: number };

export type OperationRow = {
  readonly operationId: UUID;
  readonly ownerId: OwnerId;
  readonly clientKey: string;
  readonly kind: string;
  readonly disposition: string;
  readonly version: number;
  readonly requestSha: Sha256;
  readonly setupSha: Sha256;
  readonly captureSha: Sha256 | null;
};
export type CampaignHeadRow = {
  readonly campaignId: UUID;
  readonly version: number;
  readonly headSceneId: UUID | null;
};

export type Binding = {
  readonly operation: OperationRow;
  readonly campaign: CampaignHeadRow | null;
  readonly capture: Encoded<Capture> | null;
  readonly setup: Encoded<Setup>;
  readonly request: Exact;
  readonly permission: Permission;
  readonly originalGrants: G;
};

export type ReadSelection = {
  readonly ownerId: OwnerId;
  readonly campaignId: UUID;
  readonly sceneId: UUID;
  readonly sequence: number;
  readonly postView: V;
  readonly passageHandle: Handle;
  readonly d: D;
  readonly adoptionRef: F;
  readonly offerId: UUID | null;
  readonly title: string;
  readonly selectedVersions: readonly (readonly [slotId: UUID, versionId: UUID])[];
};

/** Immutable expected action/subject carried with the binding. */
export type AdmissionContext = {
  readonly binding: Binding;
  readonly action: 'admit' | 'recoveryAdmit';
  readonly subject: F | null;
};
export type ActionContext = {
  readonly binding: Binding;
  readonly action: AuthorityAction;
  readonly scope: Scope;
  readonly subject: F | null;
};

/**
 * Minted only by the server's single withWrite callback (WeakMap of exact Transaction and binding, deleted in
 * finally). Nominal: a plain object of any shape does not typecheck as TxContext.
 */
export interface TxContext { readonly [txContextBrand]: true }

/** Distinct refusals: never a boolean allow. */
export type Refusal<R extends string = string> = { readonly status: 'refused'; readonly reason: R };
export type Absent = { readonly status: 'absent' };
export type Mismatch = { readonly status: 'mismatch' };
export type Ok<T> = { readonly status: 'ok'; readonly value: T };
export type PortResult<T, R extends string = string> = Ok<T> | Absent | Mismatch | Refusal<R>;

/** Replay disposition for a record: fresh write, exact prior receipt, or differing bytes for same identity. */
export type RecordOutcome<T> =
  | { readonly status: 'recorded'; readonly record: T }
  | { readonly status: 'replay'; readonly record: T }
  | { readonly status: 'conflict' }
  | Absent
  | Refusal;

export type ManifestDecision = Ok<true> | Refusal<'not-in-manifest' | 'kind-not-allowed'>;
export type ChargeResult = Ok<{ readonly chargedBytes: number }> | Refusal<'budget-exhausted' | 'bounds'>;

export type SetupSelection =
  | Ok<{ readonly setup: Encoded<Setup>; readonly grants: G }>
  | Refusal<'preset-unknown' | 'manifest' | 'grants-unavailable' | 'denied'>;

export type MountDisposition = 'matching' | 'revoked-or-mismatch' | 'unavailable';
export type LockedMounts = { readonly disposition: MountDisposition; readonly mounts: readonly GEntry[] };

export type StagePlan = { readonly stage: Encoded<Stage>; readonly plan: Encoded<Plan> };
export type StageReservation = { readonly stage: Encoded<Stage>; readonly plan: Encoded<Plan>; readonly planF: F };

export type CustodyEvidence = {
  readonly stage: Encoded<Stage> | null;
  readonly plan: Encoded<Plan> | null;
  readonly openingPrepared: Encoded<OpeningPrepared> | null;
  readonly start: Encoded<Start> | null;
  readonly bind: Encoded<Bind> | null;
  readonly invocation: Encoded<Invocation> | null;
  readonly dispatch: Encoded<Dispatch> | null;
  readonly settlement: Encoded<Settlement> | null;
  readonly events: readonly Encoded<Event>[];
  readonly permitSlots: readonly [Encoded<Permit> | null, Encoded<Permit> | null];
  readonly retirementSlots: readonly [Encoded<Retirement> | null, Encoded<Retirement> | null];
};

export type PreparedOpening = { readonly prepared: Encoded<OpeningPrepared>; readonly refs: readonly F[] };
export type PassageRead = Ok<{ readonly selection: ReadSelection; readonly bodyCanonical: Exact }> | Absent | Refusal<'unavailable'>;

export interface ComponentPorts {
  /** Synchronous; null for anything not issued by the fixture manifest. */
  authenticateActor(actor: unknown): OwnerId | null;
  authenticateOrigin(origin: unknown, operationId: UUID, action: AuthorityAction): RegisteredOrigin | null;
  /** Structural brand/identity check, not an authorization decision. Server-minted context must match exact tx, action and scope; rejects foreign/missing/expired contexts. */
  assertContext(tx: Transaction, ctx: TxContext, action: AuthorityAction, scope: Scope): boolean;

  readPermission(tx: Transaction, ownerId: OwnerId): Promise<Permission | null>;
  lockPermission(tx: Transaction, ownerId: OwnerId): Promise<Permission | null>;
  selectSetup(tx: Transaction, actor: Actor, command: Exact, scopeIds: Scope): Promise<SetupSelection>;
  assertManifest(tx: Transaction, ownerId: OwnerId, clientKey: string, kind: string): Promise<ManifestDecision>;
  charge(tx: Transaction, ownerKey: string, kind: string, setup: Encoded<Setup>): Promise<ChargeResult>;
  lockMounts(tx: Transaction, binding: Binding): Promise<LockedMounts>;
  /** Driver-supplied own managed SQL callback; tx is that callback's own transaction. */
  prepareOriginalOpening(tx: Transaction, ctx: TxContext): Promise<PortResult<PreparedOpening>>;
  verifyOpening(tx: Transaction, ctx: TxContext, prepared: PreparedOpening): Promise<PortResult<V>>;
  planStage(tx: Transaction, ctx: TxContext): Promise<PortResult<StagePlan>>;
  reserveStage(tx: Transaction, ctx: TxContext, plan: StagePlan): Promise<PortResult<StageReservation>>;
  lockCustody(tx: Transaction, ctx: TxContext): Promise<PortResult<CustodyEvidence>>;

  recordStart(tx: Transaction, ctx: TxContext, subject: Encoded<Start>): Promise<RecordOutcome<Encoded<Start>>>;
  recordBind(tx: Transaction, ctx: TxContext, subject: Encoded<Bind>): Promise<RecordOutcome<Encoded<Bind>>>;
  recordInvocation(tx: Transaction, ctx: TxContext, subject: Encoded<Invocation>): Promise<RecordOutcome<Encoded<Invocation>>>;
  recordDispatch(tx: Transaction, ctx: TxContext, subject: Encoded<Dispatch>): Promise<RecordOutcome<Encoded<Dispatch>>>;
  recordSettlement(tx: Transaction, ctx: TxContext, subject: Encoded<Settlement>): Promise<RecordOutcome<Encoded<Settlement>>>;
  recordUndispatched(tx: Transaction, ctx: TxContext, subject: Encoded<Settlement>): Promise<RecordOutcome<Encoded<Settlement>>>;
  recordComplete(tx: Transaction, ctx: TxContext, subject: Encoded<Result>): Promise<RecordOutcome<Encoded<Result>>>;
  recordMark(tx: Transaction, ctx: TxContext, subject: Encoded<Mark>): Promise<RecordOutcome<Encoded<Event>>>;

  /** SQL-only, caller transaction; only via private preparePublicationLocked. */
  preparePublication(tx: Transaction, ctx: TxContext, result: Encoded<Result>): Promise<PortResult<Encoded<Prepared>>>;

  reserveRecovery(tx: Transaction, ctx: TxContext, subject: Encoded<Permit>): Promise<RecordOutcome<Encoded<Permit>>>;
  retireRecovery(tx: Transaction, ctx: TxContext, subject: Encoded<Retirement>): Promise<RecordOutcome<Encoded<Retirement>>>;
  consumeRecovery(tx: Transaction, ctx: TxContext, subject: Encoded<Permit>): Promise<PortResult<{ readonly consumed: Encoded<Permit> }>>;

  adoptPrepared(tx: Transaction, ctx: TxContext, result: Encoded<Result>, prepared: Encoded<Prepared>): Promise<PortResult<Encoded<Adoption>>>;
  /** Own bounded read-only transaction; core rechecks current rights/selector afterwards. */
  readPassage(selection: ReadSelection, deadline: Deadline): Promise<PassageRead>;
}
