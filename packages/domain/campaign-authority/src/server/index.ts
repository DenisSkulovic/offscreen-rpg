/** Explicit server surface of @offscreen/campaign-authority. Named exports only; no wildcard, row writer, tx minting, lock or phase-edge export. */
export { createPlayerService, createDriverService } from './service.js';
export type { ServiceDeps, DriverDeps, PlayerService, DriverService } from './service.js';
export type { AttemptCode, SubmitOpeningResult, AdmissionDeps } from './admission.js';
export type { SubmitDecisionResult } from './decision.js';
export type { ReadResult } from './reads.js';
export type { PersistStage, OperationRef, DriveResult, DriveRefusal, Discovery, OriginalPreparationObservation } from './opening-driver.js';
export type { Actor, Origin, OwnerId, Deadline, ComponentPorts } from './ports.js';
