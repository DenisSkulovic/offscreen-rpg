/**
 * Immediate (non-waiting) HTTP mission adapter over a native Temporal client.
 * Node-only, process-free. Every native call runs inside a caller-supplied
 * RpcScope (deadline/abort/custody owner); this module issues no SDK call
 * outside a scope. Never retries, cancels, follows runs or starts eagerly.
 */
import { missionWorkflowId } from '@offscreen/agent-core';
import { acknowledgedRunId, isDuplicate, startOptions, WORKFLOW_TYPE } from './client-primitives.js';
import { createMission } from './profile.js';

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
  };
  readonly workflowService: {
    describeNamespace(request: { namespace: string }): Promise<unknown>;
  };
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

    async reconcile() {
      throw new Error('http-mission: reconcile is implemented by T02');
    },

    async get() {
      throw new Error('http-mission: get is implemented by T02');
    },
  };
}
