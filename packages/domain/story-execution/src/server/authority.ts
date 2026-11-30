/**
 * Trusted authority port ABI (CONTRACT section 3). Types only: no runtime, no DB access.
 * The fixture adapter (D06) implements this; a production adapter needs separate review.
 */
import type { Transaction } from '@offscreen/db';
import type { LocalId, NativeRunId, Sha256 } from '../contracts/identity.js';
import type { ExactBytes } from './codec.js';

export type { ExactBytes };
/** `UUID` in the contract means the local ID class. */
export type UUID = LocalId;
export type Tx = Transaction;

export type Scope = Readonly<{
  ownerId: string;
  campaignId: UUID;
  operationId: UUID;
  missionId: UUID;
  reservedSceneId: UUID;
}>;

export type Action =
  | 'initialize'
  | 'reserve-start'
  | 'bind'
  | 'gate'
  | 'prepare'
  | 'reserve-invocation'
  | 'settle-invocation'
  | 'freeze-delivery'
  | 'body'
  | 'seal'
  | 'result'
  | 'publish'
  | 'publication-receipt'
  | 'observe'
  | 'quarantine';

export type BindingPhase =
  'admitted' | 'running' | 'held' | 'uncertain' | 'published' | 'rejected';

export type Binding = Readonly<{
  scope: Scope;
  capture: ExactBytes;
  baseSequence: number;
  baseSceneId: UUID | null;
  viewId: UUID;
  grantEpoch: number;
  phase: BindingPhase;
  version: number;
  active: boolean;
}>;

export const REASONS = [
  'start-exhausted',
  'unreserved-native',
  'native-mismatch',
  'native-terminal',
  'authority-revoked',
  'observation-unavailable',
  'deadline',
  'effect-unsettled',
  'invalid-result',
  'custody-conflict',
] as const;
export type Reason = (typeof REASONS)[number];

export type StatusEvidence = Readonly<{ scope: Scope; captureSha: Sha256 }> &
  (
    | Readonly<{ kind: 'bound'; runId: NativeRunId }>
    | Readonly<{
        kind: 'parked' | 'held' | 'uncertain' | 'rejected';
        reason: Reason;
      }>
  );

export type EffectReservation = Readonly<{
  invocationId: UUID;
  requestSha: Sha256;
  ownerReceiptId: UUID;
}>;

export type PriorRead = Readonly<{
  invocationId: UUID;
  request: ExactBytes;
  receipt: ExactBytes;
  value: ExactBytes;
  presentation: ExactBytes;
}>;

export interface FixtureAuthorityPort {
  /** null only for unknown/corrupt scope; a retained inactive binding is not null. */
  lock(tx: Tx, operationId: UUID, action: Action): Promise<Binding | null>;
  mark(tx: Tx, binding: Binding, evidence: StatusEvidence): Promise<Binding>;
  reserveEffect(
    tx: Tx,
    binding: Binding,
    invocationId: UUID,
    request: ExactBytes,
    priorRead: PriorRead | null,
  ): Promise<EffectReservation>;
  settleEffect(
    tx: Tx,
    binding: Binding,
    reservation: EffectReservation,
    priorRead: PriorRead | null,
  ): Promise<ExactBytes>;
  readEffect(
    tx: Tx,
    binding: Binding,
    invocationId: UUID,
  ): Promise<Readonly<{ receipt: ExactBytes; value: ExactBytes }> | null>;
  seal(tx: Tx, binding: Binding, body: ExactBytes): Promise<ExactBytes>;
  publish(
    tx: Tx,
    binding: Binding,
    result: ExactBytes,
    body: ExactBytes,
    seal: ExactBytes,
  ): Promise<ExactBytes>;
  checkPublicationDisclosure(tx: Tx, binding: Binding): Promise<boolean>;
  /** Only after authentic origin and a current disclosure check. */
  readPublished(tx: Tx, binding: Binding): Promise<ExactBytes | null>;
}
