/**
 * Immediate (non-waiting) HTTP mission adapter over a native Temporal client.
 * Node-only, process-free. Every native call runs inside a caller-supplied
 * RpcScope (deadline/abort/custody owner); this module issues no SDK call
 * outside a scope. Never retries, cancels, follows runs or starts eagerly.
 */
import { missionWorkflowId, type MissionV1 } from '@offscreen/agent-core';
import proto from '@temporalio/proto';
import { defaultPayloadConverter } from '@temporalio/common';
import {
  acknowledgedRunId,
  assertExactDescription,
  decodeExactStart,
  isDuplicate,
  isNotFound,
  isRunId,
  Refusal,
  startOptions,
  WORKFLOW_TYPE,
} from './client-primitives.js';
import { createMission, parseResult } from './profile.js';

const { EventType, HistoryEventFilterType, WorkflowExecutionStatus } = proto.temporal.api.enums.v1;


export type MissionErrorCode =
  | 'not-ready'
  | 'already-started'
  | 'start-uncertain'
  | 'execution-unknown'
  | 'execution-mismatch'
  | 'observation-unavailable';

export type MissionTerminalStatus = 'failed' | 'cancelled' | 'terminated' | 'timed-out';

export interface MissionIds {
  readonly missionId: string;
  readonly workflowId: string;
  readonly runId: string;
}

/** Exact IDs on every success; code only where the status carries one. */
export type MissionReply =
  | (MissionIds & { readonly ok: true; readonly status: 'accepted' | 'running' | 'completed' })
  | (MissionIds & { readonly ok: true; readonly status: 'denied'; readonly code: string })
  | (MissionIds & { readonly ok: true; readonly status: MissionTerminalStatus; readonly code: string })
  | { readonly ok: false; readonly code: MissionErrorCode };

/** Scope owner for one operation: deadline, abort and settlement custody. */
export interface RpcScope {
  rpc<T>(fn: () => Promise<T>): Promise<T>;
}

/** Structural subset of the native `Client` used here. */
export interface MissionNativeClient {
  readonly workflow: {
    start(workflowType: string, options: never): Promise<{ readonly firstExecutionRunId?: unknown }>;
    getHandle(
      workflowId: string,
      runId?: string,
      options?: { readonly followRuns?: boolean },
    ): { describe(): Promise<unknown> };
  };
  readonly workflowService: {
    describeNamespace(request: { namespace: string }): Promise<unknown>;
    getWorkflowExecutionHistory(request: HistoryRequest): Promise<unknown>;
  };
}

/** One-page, non-waiting native history request (no page token ever sent). */
export interface HistoryRequest {
  readonly namespace: string;
  readonly execution: { readonly workflowId: string; readonly runId: string };
  readonly maximumPageSize: 1;
  readonly waitNewEvent: false;
  readonly skipArchival: true;
  readonly historyEventFilterType: number;
}

export interface ImmediateMissionClientConfig {
  readonly client: MissionNativeClient;
  readonly namespace: string;
  readonly namespaceId: string;
  /** Fixed task queue from validated configuration. */
  readonly queue: string;
  /** `namespaceRefusal` from @offscreen/temporal-runtime/client, injected at composition. */
  readonly namespaceRefusal: (
    response: unknown,
    expected: { readonly namespace: string; readonly namespaceId: string },
  ) => string | null;
  /** Called when the namespace is readable but not the admitted one; the owner must fail. */
  readonly onNamespaceMismatch: (code: string) => void;
}

export interface MissionRequest {
  /** Lower UUIDv4 (validated at HTTP before any scope). */
  readonly missionId: string;
  readonly input: string;
}

export interface ImmediateMissionClient {
  submit(scope: RpcScope, request: MissionRequest): Promise<MissionReply>;
  /** T02: read-only exact reconcile (candidate resolution, original-input comparison). */
  reconcile(scope: RpcScope, request: MissionRequest): Promise<MissionReply>;
  /** T02: read-only exact status of one explicit Run. */
  get(scope: RpcScope, ref: { readonly missionId: string; readonly runId: string }): Promise<MissionReply>;
}

function rec(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

/** Canonical decimal string of a native event ID (number, string or Long); null if unsafe. */
function eventIdString(value: unknown): string | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? String(value) : null;
  if (typeof value === 'string') return /^(0|[1-9][0-9]*)$/.test(value) ? value : null;
  const long = rec(value);
  if (long !== null && typeof long.low === 'number' && typeof long.high === 'number' && typeof long.toString === 'function') {
    const text = String(long.toString());
    return /^(0|[1-9][0-9]*)$/.test(text) ? text : null;
  }
  return null;
}

const STATUS_NAMES: ReadonlyMap<number, string> = new Map([
  [WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_RUNNING, 'RUNNING'],
  [WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_COMPLETED, 'COMPLETED'],
  [WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_FAILED, 'FAILED'],
  [WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_CANCELED, 'CANCELLED'],
  [WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_TERMINATED, 'TERMINATED'],
  [WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_TIMED_OUT, 'TIMED_OUT'],
]);

interface CloseShape {
  readonly eventType: number;
  readonly attributes: string;
  readonly status: MissionTerminalStatus | 'completed';
  readonly code: string;
}

const CLOSE_SHAPES: ReadonlyMap<number, CloseShape> = new Map([
  [
    WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_COMPLETED,
    { eventType: EventType.EVENT_TYPE_WORKFLOW_EXECUTION_COMPLETED, attributes: 'workflowExecutionCompletedEventAttributes', status: 'completed', code: '' },
  ],
  [
    WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_FAILED,
    { eventType: EventType.EVENT_TYPE_WORKFLOW_EXECUTION_FAILED, attributes: 'workflowExecutionFailedEventAttributes', status: 'failed', code: 'workflow-failed' },
  ],
  [
    WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_CANCELED,
    { eventType: EventType.EVENT_TYPE_WORKFLOW_EXECUTION_CANCELED, attributes: 'workflowExecutionCanceledEventAttributes', status: 'cancelled', code: 'workflow-cancelled' },
  ],
  [
    WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_TERMINATED,
    { eventType: EventType.EVENT_TYPE_WORKFLOW_EXECUTION_TERMINATED, attributes: 'workflowExecutionTerminatedEventAttributes', status: 'terminated', code: 'workflow-terminated' },
  ],
  [
    WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_TIMED_OUT,
    { eventType: EventType.EVENT_TYPE_WORKFLOW_EXECUTION_TIMED_OUT, attributes: 'workflowExecutionTimedOutEventAttributes', status: 'timed-out', code: 'workflow-timed-out' },
  ],
]);

/** Exactly one event from a one-page response; empty is unavailable, extra is a mismatch. */
function singleEvent(response: unknown): Record<string, unknown> {
  // Native GetWorkflowExecutionHistoryResponse carries events at response.history.events.
  const events = rec(rec(response)?.history)?.events;
  if (!Array.isArray(events) || events.length === 0) throw new Refusal('history-empty');
  const event = rec(events[0]);
  if (events.length !== 1 || event === null) throw new Refusal('history-malformed');
  return event;
}

function failureReply(error: unknown): { ok: false; code: MissionErrorCode } {
  if (error instanceof Refusal) {
    return { ok: false, code: error.code === 'history-empty' ? 'observation-unavailable' : 'execution-mismatch' };
  }
  if (isNotFound(error)) return { ok: false, code: 'execution-unknown' };
  return { ok: false, code: 'observation-unavailable' };
}

export function createImmediateMissionClient(config: ImmediateMissionClientConfig): ImmediateMissionClient {
  const { client, namespace, namespaceId, queue, namespaceRefusal, onNamespaceMismatch } = config;

  /** Fresh namespace verification through the scope; true only when admitted. */
  async function namespaceAdmitted(scope: RpcScope): Promise<boolean> {
    let response: unknown;
    try {
      response = await scope.rpc(() => client.workflowService.describeNamespace({ namespace }));
    } catch {
      return false;
    }
    const refusal = namespaceRefusal(response, { namespace, namespaceId });
    if (refusal === null) return true;
    if (refusal !== 'namespace-unreadable') onNamespaceMismatch(refusal);
    return false;
  }

  /** Native read inside the operation scope (namespace verified once per operation by the caller). */
  function read<T>(scope: RpcScope, fn: () => Promise<T>): Promise<T> {
    return scope.rpc(fn);
  }

  function historyRequest(workflowId: string, runId: string, filter: number): HistoryRequest {
    return {
      namespace,
      execution: { workflowId, runId },
      maximumPageSize: 1,
      waitNewEvent: false,
      skipArchival: true,
      historyEventFilterType: filter,
    };
  }

  /** Exact describe + first event + status projection for one explicit Run. */
  async function observe(
    scope: RpcScope,
    missionId: string,
    workflowId: string,
    runId: string,
    expected: MissionV1 | null,
  ): Promise<MissionReply> {
    try {
      const identity = { queue, workflowId, runId };
      const description = await read(scope, () =>
        client.workflow.getHandle(workflowId, runId, { followRuns: false }).describe(),
      );
      assertExactDescription(description, identity);
      const status = rec(rec(description)?.status);
      const code = status?.code;
      if (typeof code !== 'number') throw new Refusal('mismatch-status');
      const name = STATUS_NAMES.get(code);
      if (name === undefined || status?.name !== name) throw new Refusal('mismatch-status');

      const first = singleEvent(
        await read(scope, () =>
          client.workflowService.getWorkflowExecutionHistory(
            historyRequest(workflowId, runId, HistoryEventFilterType.HISTORY_EVENT_FILTER_TYPE_ALL_EVENT),
          ),
        ),
      );
      if (eventIdString(first.eventId) !== '1') throw new Refusal('history-malformed');
      decodeExactStart(first, identity, expected);

      const ids = { missionId, workflowId, runId };
      if (code === WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_RUNNING) {
        return { ok: true, status: 'running', ...ids };
      }
      const shape = CLOSE_SHAPES.get(code);
      if (shape === undefined) throw new Refusal('mismatch-status');
      const close = singleEvent(
        await read(scope, () =>
          client.workflowService.getWorkflowExecutionHistory(
            historyRequest(workflowId, runId, HistoryEventFilterType.HISTORY_EVENT_FILTER_TYPE_CLOSE_EVENT),
          ),
        ),
      );
      const closeId = eventIdString(close.eventId);
      if (closeId === null || !/^[1-9][0-9]*$/.test(closeId) || closeId === '1') throw new Refusal('close-malformed');
      if (close.eventType !== shape.eventType && close.eventType !== EventType[shape.eventType]) {
        throw new Refusal('close-mismatch');
      }
      const attributes = rec(close[shape.attributes]);
      if (attributes === null) throw new Refusal('close-malformed');
      const successor = attributes.newExecutionRunId;
      if (successor !== undefined && successor !== null && successor !== '') throw new Refusal('close-successor');
      if (shape.status !== 'completed') return { ok: true, status: shape.status, code: shape.code, ...ids };

      const payloads = rec(attributes.result)?.payloads;
      if (!Array.isArray(payloads) || payloads.length !== 1) throw new Refusal('result-malformed');
      const data = rec(payloads[0])?.data;
      if (!(data instanceof Uint8Array)) throw new Refusal('result-malformed');
      let decoded: unknown;
      try {
        decoded = defaultPayloadConverter.fromPayload(payloads[0] as never);
      } catch {
        throw new Refusal('result-malformed');
      }
      const outcome = parseResult(decoded);
      if (outcome === null) throw new Refusal('result-malformed');
      return outcome.status === 'completed'
        ? { ok: true, status: 'completed', ...ids }
        : { ok: true, status: 'denied', code: outcome.code, ...ids };
    } catch (error) {
      return failureReply(error);
    }
  }

  return {
    async submit(scope, request) {
      // Canonical Mission; throws only on caller bug (HTTP validates first).
      const mission = createMission(request.missionId, request.input);
      const workflowId = missionWorkflowId(mission.missionId);
      if (!(await namespaceAdmitted(scope))) return { ok: false, code: 'not-ready' };
      let started: { readonly firstExecutionRunId?: unknown };
      try {
        // One logical native start; any failure past this point may have dispatched.
        started = await scope.rpc(() =>
          client.workflow.start(WORKFLOW_TYPE, startOptions(workflowId, queue, mission) as never),
        );
      } catch (error) {
        if (isDuplicate(error)) return { ok: false, code: 'already-started' };
        return { ok: false, code: 'start-uncertain' };
      }
      const runId = acknowledgedRunId(started);
      if (runId === null) return { ok: false, code: 'start-uncertain' };
      return { ok: true, status: 'accepted', missionId: mission.missionId, workflowId, runId };
    },

    async reconcile(scope, request) {
      const mission = createMission(request.missionId, request.input);
      const workflowId = missionWorkflowId(mission.missionId);
      if (!(await namespaceAdmitted(scope))) return { ok: false, code: 'observation-unavailable' };
      let runId: unknown;
      try {
        const description = await read(scope, () =>
          client.workflow.getHandle(workflowId, undefined, { followRuns: false }).describe(),
        );
        runId = rec(description)?.runId;
      } catch (error) {
        return failureReply(error);
      }
      if (typeof runId !== 'string' || !isRunId(runId)) return { ok: false, code: 'execution-mismatch' };
      return observe(scope, mission.missionId, workflowId, runId, mission);
    },

    async get(scope, ref) {
      // Caller bug if invalid (HTTP validates first), as with submit.
      const workflowId = missionWorkflowId(createMission(ref.missionId, 'x').missionId);
      if (!isRunId(ref.runId)) throw new Error('http-mission: invalid run id');
      if (!(await namespaceAdmitted(scope))) return { ok: false, code: 'observation-unavailable' };
      return observe(scope, ref.missionId, workflowId, ref.runId, null);
    },
  };
}
