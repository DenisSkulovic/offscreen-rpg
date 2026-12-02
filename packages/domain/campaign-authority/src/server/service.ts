/**
 * Closed composition of the selected campaign-authority service (D04-E1-15 T01).
 *
 * Two SEPARATELY-held frozen closures:
 *  - player service: exactly the seven player-visible methods; actor authenticated internally via ports.authenticateActor;
 *    no origin parameter and no preparation/effect/recovery/publication-final method.
 *  - driver service: driver-only seams; every method requires a registered Origin (or one-use capability) that the
 *    underlying module authenticates internally. It is never reachable from the player closure.
 * No generic permission flag, no raw row writer, no tx minting, no lock/phase-edge export. Source-reviewed only.
 */
import type { Database } from '@offscreen/db';
import type { UUID } from '@offscreen/story-interface/narrative-campaign';
import { submitOpening } from './admission.js';
import { submitDecision } from './decision.js';
import { listCampaigns, readCurrent, readHistory, readOperation, readScene } from './reads.js';
import { discoverOpenings, driveOpening } from './opening-driver.js';
import type { OpeningDriverDeps, OperationRef, PersistStage } from './opening-driver.js';
import { publish } from './publication.js';
import type { PublicationDeps } from './publication.js';
import { complete, preparePublication } from './result.js';
import type { PrepareDeps, ResultDeps } from './result.js';
import { closeUndispatched, dispatchEffect, observeDispatch, reserveEffect, settleEffect } from './dispatch.js';
import type { DispatchDeps } from './dispatch.js';
import { admitOpeningRecovery, observeRecoveryPreparation, prepareRecoveryPublication, reserveRecovery, retireRecovery } from './recovery.js';
import type { RecoveryDeps } from './recovery.js';
import type { Actor, ComponentPorts, Deadline, Origin, OwnerId } from './ports.js';

/** Every seam injected into the player closure (db + trusted ports + optional id/clock sources + stage persistence). */
export type ServiceDeps = {
  readonly db: Pick<Database, 'transaction'>;
  /** Trusted ports; authenticateActor/readPermission/readPassage/admission ports are used by player methods. */
  readonly ports: ComponentPorts;
  readonly persistStage: PersistStage;
  readonly newId?: () => UUID;
  readonly now?: Parameters<typeof submitOpening>[0]['now'];
};

/** Every seam injected into the driver closure. All stores/registries are trusted-composition bindings. */
export type DriverDeps = {
  readonly opening: OpeningDriverDeps;
  readonly result: ResultDeps;
  readonly prepare: PrepareDeps;
  readonly publication: PublicationDeps;
  readonly dispatch: DispatchDeps;
  readonly recovery: RecoveryDeps;
};

type Command = unknown;
type Request = unknown;

export type PlayerService = Readonly<{
  submitOpening: (actor: Actor, command: Command, deadline: Deadline) => ReturnType<typeof submitOpening>;
  submitDecision: (actor: Actor, command: Command, deadline: Deadline) => ReturnType<typeof submitDecision>;
  readOperation: (actor: Actor, request: Request, deadline: Deadline) => ReturnType<typeof readOperation>;
  readCurrent: (actor: Actor, request: Request, deadline: Deadline) => ReturnType<typeof readCurrent>;
  readScene: (actor: Actor, request: Request, deadline: Deadline) => ReturnType<typeof readScene>;
  readHistory: (actor: Actor, request: Request, deadline: Deadline) => ReturnType<typeof readHistory>;
  listCampaigns: (actor: Actor, request: Request, deadline: Deadline) => ReturnType<typeof listCampaigns>;
}>;

export function createPlayerService(deps: ServiceDeps): PlayerService {
  // Detached, frozen copy: later mutation of the caller's object cannot alter the closure. No port is invoked here.
  const reads = Object.freeze({ db: deps.db, ports: deps.ports });
  const admission = Object.freeze({
    db: deps.db,
    ports: deps.ports,
    ...(deps.newId === undefined ? {} : { newId: deps.newId }),
    ...(deps.now === undefined ? {} : { now: deps.now }),
  });
  const decision = Object.freeze({ ...admission, persistStage: deps.persistStage });
  return Object.freeze({
    submitOpening: (actor, command, deadline) => submitOpening(admission, actor, command, deadline),
    submitDecision: (actor, command, deadline) => submitDecision(decision, actor, command, deadline),
    readOperation: (actor, request, deadline) => readOperation(reads, actor, request, deadline),
    readCurrent: (actor, request, deadline) => readCurrent(reads, actor, request, deadline),
    readScene: (actor, request, deadline) => readScene(reads, actor, request, deadline),
    readHistory: (actor, request, deadline) => readHistory(reads, actor, request, deadline),
    listCampaigns: (actor, request, deadline) => listCampaigns(reads, actor, request, deadline),
  });
}

type Second<F> = F extends (a: never, b: infer B, ...rest: never[]) => unknown ? B : never;
type Third<F> = F extends (a: never, b: never, c: infer C, ...rest: never[]) => unknown ? C : never;
type Fourth<F> = F extends (a: never, b: never, c: never, d: infer D, ...rest: never[]) => unknown ? D : never;

/** Driver-only seam: separate object, never merged into or reachable from the player service. */
export type DriverService = Readonly<{
  discoverOpenings: (owner: OwnerId, clientKeys: readonly UUID[], deadline: Deadline) => ReturnType<typeof discoverOpenings>;
  driveOpening: (driverOrigin: Origin, ref: OperationRef, deadline: Deadline) => ReturnType<typeof driveOpening>;
  complete: (origin: unknown, subject: Third<typeof complete>, deadline: Deadline) => ReturnType<typeof complete>;
  preparePublication: (origin: unknown, subject: Third<typeof preparePublication>, deadline: Deadline) => ReturnType<typeof preparePublication>;
  publish: (origin: unknown, subject: Third<typeof publish>, deadline: Deadline, recovery?: Parameters<typeof publish>[4]) => ReturnType<typeof publish>;
  reserveEffect: (input: Second<typeof reserveEffect>) => ReturnType<typeof reserveEffect>;
  dispatchEffect: (capability: unknown, input: Third<typeof dispatchEffect>) => ReturnType<typeof dispatchEffect>;
  observeDispatch: (input: Second<typeof observeDispatch>) => ReturnType<typeof observeDispatch>;
  settleEffect: (input: Second<typeof settleEffect>) => ReturnType<typeof settleEffect>;
  closeUndispatched: (input: Second<typeof closeUndispatched>) => ReturnType<typeof closeUndispatched>;
  reserveRecovery: (origin: unknown, subject: Third<typeof reserveRecovery>, purpose: Fourth<typeof reserveRecovery>, deadline: Deadline) => ReturnType<typeof reserveRecovery>;
  prepareRecoveryPublication: (capability: unknown, deadline: Deadline) => ReturnType<typeof prepareRecoveryPublication>;
  observeRecoveryPreparation: (capability: unknown, deadline: Deadline) => ReturnType<typeof observeRecoveryPreparation>;
  admitOpeningRecovery: (capability: unknown, deadline: Deadline) => ReturnType<typeof admitOpeningRecovery>;
  retireRecovery: (parentObserver: unknown, subject: Third<typeof retireRecovery>, deadline: Deadline) => ReturnType<typeof retireRecovery>;
}>;

export function createDriverService(deps: DriverDeps): DriverService {
  const d = Object.freeze({ ...deps });
  return Object.freeze({
    discoverOpenings: (owner, clientKeys, deadline) => discoverOpenings(d.opening, owner, clientKeys, deadline),
    driveOpening: (driverOrigin, ref, deadline) => driveOpening(d.opening, driverOrigin, ref, deadline),
    complete: (origin, subject, deadline) => complete(d.result, origin, subject, deadline),
    preparePublication: (origin, subject, deadline) => preparePublication(d.prepare, origin, subject, deadline),
    publish: (origin, subject, deadline, recovery) => publish(d.publication, origin, subject, deadline, recovery),
    reserveEffect: (input) => reserveEffect(d.dispatch, input),
    dispatchEffect: (capability, input) => dispatchEffect(d.dispatch, capability, input),
    observeDispatch: (input) => observeDispatch(d.dispatch, input),
    settleEffect: (input) => settleEffect(d.dispatch, input),
    closeUndispatched: (input) => closeUndispatched(d.dispatch, input),
    reserveRecovery: (origin, subject, purpose, deadline) => reserveRecovery(d.recovery, origin, subject, purpose, deadline),
    prepareRecoveryPublication: (capability, deadline) => prepareRecoveryPublication(d.recovery, capability, deadline),
    observeRecoveryPreparation: (capability, deadline) => observeRecoveryPreparation(d.recovery, capability, deadline),
    admitOpeningRecovery: (capability, deadline) =>
      admitOpeningRecovery(
        {
          ...d.opening,
          store: d.recovery.store,
          registry: d.recovery.registry,
          ...(d.recovery.clock === undefined ? {} : { clock: d.recovery.clock }),
        },
        capability,
        deadline,
      ),
    retireRecovery: (parentObserver, subject, deadline) => retireRecovery(d.recovery, parentObserver, subject, deadline),
  });
}
