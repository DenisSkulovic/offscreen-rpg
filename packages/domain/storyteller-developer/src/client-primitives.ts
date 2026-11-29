/**
 * Shared exact-Run primitives moved verbatim from the Worker execution client.
 * Pure: no process, Worker or app imports. Semantics and refusal codes are
 * unchanged from the legacy CLI.
 */
import { missionWorkflowId, type MissionV1 } from '@offscreen/agent-core';
import { defaultPayloadConverter } from '@temporalio/common';
import { DEFINITION_ID, parseMission } from './profile.js';

/** Safe classified refusal. The message is the static code and nothing else. */
export class Refusal extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = 'Refusal';
    this.code = code;
  }
}

export const WORKFLOW_TYPE = 'storytellerDeveloperMissionV1';
export const WORKFLOW_EXECUTION_TIMEOUT = '120s';
const STARTED_EVENT = 1;
const STARTED_EVENT_NAME = 'EVENT_TYPE_WORKFLOW_EXECUTION_STARTED';

export interface ExactIdentity {
  readonly queue: string;
  readonly workflowId: string;
  readonly runId: string;
}

function rec(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function errorName(error: unknown): string {
  const name = rec(error)?.name;
  return typeof name === 'string' ? name : '';
}

const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isRunId = (value: string): boolean => RUN_ID.test(value);

export function isNotFound(error: unknown): boolean {
  return errorName(error) === 'WorkflowNotFoundError' || rec(error)?.code === 5;
}

export function isDuplicate(error: unknown): boolean {
  return errorName(error) === 'WorkflowExecutionAlreadyStartedError';
}

/** Fixed start policy and an explicit (possibly proof-only malformed) argument. */
export function startOptions(workflowId: string, queue: string, arg: unknown): Record<string, unknown> {
  return {
    workflowId,
    taskQueue: queue,
    args: [arg],
    workflowIdReusePolicy: 'REJECT_DUPLICATE',
    workflowIdConflictPolicy: 'FAIL',
    followRuns: false,
    workflowExecutionTimeout: WORKFLOW_EXECUTION_TIMEOUT,
    retry: { maximumAttempts: 1 },
  };
}

/** The started handle's first Run ID when it is a canonical UUID, else null. */
export function acknowledgedRunId(handle: { readonly firstExecutionRunId?: unknown }): string | null {
  const runId = handle.firstExecutionRunId;
  return typeof runId === 'string' && isRunId(runId) ? runId : null;
}

function sameMission(a: MissionV1, b: MissionV1): boolean {
  return (
    a.version === b.version &&
    a.missionId === b.missionId &&
    a.definitionId === b.definitionId &&
    a.definitionVersion === b.definitionVersion &&
    a.input === b.input &&
    a.requestedTools.length === b.requestedTools.length &&
    a.maxSteps === b.maxSteps
  );
}

/** Throws Refusal('mismatch-describe') unless type, queue, workflow and run all match. */
export function assertExactDescription(raw: unknown, identity: ExactIdentity): void {
  const description = rec(raw);
  if (
    description === null ||
    description.workflowId !== identity.workflowId ||
    description.runId !== identity.runId ||
    description.type !== WORKFLOW_TYPE ||
    description.taskQueue !== identity.queue
  ) {
    throw new Refusal('mismatch-describe');
  }
}

/**
 * Decode and verify the first history event. Throws Refusal('history-malformed' |
 * 'mismatch-type' | 'mismatch-queue' | 'mismatch-payload' | 'mismatch-profile' |
 * 'mismatch-identity' | 'mismatch-request'); returns the started MissionV1.
 */
export function decodeExactStart(rawEvent: unknown, identity: ExactIdentity, expected: MissionV1 | null): MissionV1 {
  const first = rec(rawEvent);
  if (first === null || (first.eventType !== STARTED_EVENT && first.eventType !== STARTED_EVENT_NAME)) {
    throw new Refusal('history-malformed');
  }
  const attributes = rec(first.workflowExecutionStartedEventAttributes);
  if (attributes === null) throw new Refusal('history-malformed');
  if (rec(attributes.workflowType)?.name !== WORKFLOW_TYPE) throw new Refusal('mismatch-type');
  if (rec(attributes.taskQueue)?.name !== identity.queue) throw new Refusal('mismatch-queue');
  const payloads = rec(attributes.input)?.payloads;
  if (!Array.isArray(payloads) || payloads.length !== 1) throw new Refusal('mismatch-payload');
  let decoded: unknown;
  try {
    decoded = defaultPayloadConverter.fromPayload(payloads[0] as never);
  } catch {
    throw new Refusal('mismatch-payload');
  }
  const mission = parseMission(decoded);
  if (mission === null || mission.definitionId !== DEFINITION_ID) throw new Refusal('mismatch-profile');
  if (missionWorkflowId(mission.missionId) !== identity.workflowId) throw new Refusal('mismatch-identity');
  if (expected !== null && !sameMission(mission, expected)) throw new Refusal('mismatch-request');
  return mission;
}
