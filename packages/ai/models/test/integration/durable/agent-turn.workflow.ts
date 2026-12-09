// AGF-06 T02: the test-only Workflow host over the host-neutral `runTurn` (E1-B). Imports ONLY
// `@offscreen/agents/turn` and `@temporalio/workflow` at runtime (the Activity types are a type-only import).
// Ports are ordinary Activities with `maximumAttempts: 1`. The owner is the exact Run, derived inside each Activity
// from its own `Info`; this file passes no executor identity. The host never calls `continueAsNew`: before each
// step it checks `historySize` and `continueAsNewSuggested` and refuses the step at the admitted limit.
import {
  ActivityCancellationType,
  CancellationScope,
  defineQuery,
  isCancellation,
  proxyActivities,
  setHandler,
  workflowInfo,
} from '@temporalio/workflow';
import { fixtureTurnLimits, runTurn } from '@offscreen/agents/turn';
import type {
  AgentManifest,
  StepObservation,
  ToolOutcome,
  TurnOutcome,
  TurnPorts,
} from '@offscreen/agents/turn';
import type {
  AgentActivities,
  AgentSpec,
  ReadbackResult,
} from './activities.ts';

export interface AgentTurnInput {
  readonly agent: AgentSpec;
  readonly manifest: AgentManifest;
  readonly instructions: string;
  /** Admitted task identity; `operationRef` is `taskId:runId:turnId` (computed by the turn core). */
  readonly taskId: string;
  readonly runId: string;
  readonly turnId: string;
  readonly mission: string;
  readonly userInput: string;
  readonly scopeRef: string;
  /** Turn deadline relative to Workflow time. */
  readonly deadlineMs: number;
  readonly limits?: Readonly<Record<string, number>>;
  /** Admitted per-turn history budget (bytes); the step is refused above it. Default 1 MiB. */
  readonly historyBudgetBytes?: number;
  readonly heartbeatTimeoutMs?: number;
  readonly activityTimeoutMs?: number;
  /** TEST ONLY (D7e): forwarded into Activity input; the Activity ignores it and refuses a mismatch. */
  readonly plantedExecutor?: {
    readonly namespace?: string;
    readonly workflowId?: string;
    readonly runId?: string;
  };
  /** TEST ONLY: restrict the planted identity to the step or the tool Activity (default: both). */
  readonly plantedOn?: 'step' | 'tool';
}
export interface AgentTurnResult {
  readonly operationRef: string;
  readonly open: string;
  readonly operationId?: string;
  /** Absent when the task was not opened or found. */
  readonly outcome?: TurnOutcome;
  readonly closed?: string;
  readonly historySize: number;
}
export interface AgentTurnIdentity {
  readonly operationRef: string;
  readonly workflowId: string;
  readonly runId: string;
}

export const identityQuery = defineQuery<AgentTurnIdentity>('identity');

type Control = Pick<
  AgentActivities,
  'openAgentTask' | 'readbackAgentTool' | 'closeAgentOperation'
>;
/** Test-only seam used by `reordered.workflow.ts` (D4 negative). */
export interface TurnVariant {
  readonly beforeGeneration?: (
    control: Control,
    input: AgentTurnInput,
  ) => Promise<void>;
}

const BUDGET_DEFAULT = 1_048_576;

export async function executeAgentTurn(
  input: AgentTurnInput,
  variant: TurnVariant = {},
): Promise<AgentTurnResult> {
  const operationRef = `${input.taskId}:${input.runId}:${input.turnId}`;
  setHandler(identityQuery, () => ({
    operationRef,
    workflowId: workflowInfo().workflowId,
    runId: workflowInfo().runId,
  }));
  const budget = input.historyBudgetBytes ?? BUDGET_DEFAULT;
  const startToClose = input.activityTimeoutMs ?? 60_000;
  const heartbeatTimeout = input.heartbeatTimeoutMs ?? 5_000;
  const once = { maximumAttempts: 1 } as const;
  const control = proxyActivities<AgentActivities>({
    startToCloseTimeout: startToClose,
    retry: once,
  });
  const generation = proxyActivities<AgentActivities>({
    startToCloseTimeout: startToClose,
    heartbeatTimeout,
    retry: once,
    cancellationType: ActivityCancellationType.WAIT_CANCELLATION_COMPLETED,
  });
  const tool = proxyActivities<AgentActivities>({
    startToCloseTimeout: startToClose,
    heartbeatTimeout,
    retry: once,
    cancellationType: ActivityCancellationType.WAIT_CANCELLATION_COMPLETED,
  });

  // The Workflow cancellation state; `isCancelled()` reads it (record section 2.4 cancellation rule).
  let cancelled = false;
  CancellationScope.current().cancelRequested.catch(() => {
    cancelled = true;
  });

  const opened = await control.openAgentTask({ taskId: input.taskId });
  if (
    (opened.kind !== 'opened' && opened.kind !== 'existing') ||
    opened.operationId === undefined
  ) {
    return {
      operationRef,
      open: opened.kind,
      historySize: workflowInfo().historySize,
    };
  }
  const operationId = opened.operationId;
  const plantedFor = (on: 'step' | 'tool') =>
    input.plantedExecutor === undefined ||
    (input.plantedOn !== undefined && input.plantedOn !== on)
      ? {}
      : { executor: input.plantedExecutor };
  const toolKind = (name: string): 'read' | 'write' | undefined =>
    input.manifest.tools.find((t) => t.name === name)?.kind;

  /** Non-cancellable readback of a mutating tool's effect, mapped to the settled ToolOutcome. */
  const resolveByReadback = async (
    call: Parameters<TurnPorts['invokeTool']>[0],
    wasCancelled: boolean,
  ): Promise<ToolOutcome> => {
    let readback: ReadbackResult;
    try {
      readback = await CancellationScope.nonCancellable(() =>
        control.readbackAgentTool({
          taskId: input.taskId,
          toolName: call.toolName,
          input: call.input,
        }),
      );
    } catch {
      // A failed or timed-out readback proves nothing: hold as unknown (never retried, never assumed absent).
      return { kind: 'unknown', recoveryRef: `recover:${call.effectKey}` };
    }
    if (readback.state === 'applied') {
      return wasCancelled
        ? { kind: 'cancelled', effect: 'applied' }
        : {
            kind: 'ok',
            output: {
              recordId: readback.recordId,
              revision: readback.revision,
              label: readback.label,
            },
          };
    }
    if (readback.state === 'absent') {
      return wasCancelled
        ? { kind: 'cancelled', effect: 'none' }
        : { kind: 'failed', code: 'tool-activity-failed', effect: 'none' };
    }
    return { kind: 'unknown', recoveryRef: `recover:${call.effectKey}` };
  };

  const ports: TurnPorts = {
    async generateStep(request): Promise<StepObservation> {
      const info = workflowInfo();
      if (info.continueAsNewSuggested || info.historySize > budget) {
        return { kind: 'refused', code: 'context-limit' };
      }
      if (cancelled) {
        return { kind: 'cancelled', code: 'workflow-cancelled' };
      }
      try {
        await variant.beforeGeneration?.(control, input);
        return await generation.generateAgentStep({
          taskId: input.taskId,
          operationId,
          agent: input.agent,
          request,
          ...plantedFor('step'),
        });
      } catch (error) {
        if (isCancellation(error) || cancelled) {
          return { kind: 'cancelled', code: 'workflow-cancelled' };
        }
        return { kind: 'unknown', code: 'generation-activity-failed' };
      }
    },
    async invokeTool(call): Promise<ToolOutcome> {
      let outcome: ToolOutcome;
      try {
        outcome = await tool.executeAgentTool({
          taskId: input.taskId,
          operationRef,
          agent: input.agent,
          call,
          ...plantedFor('tool'),
        });
      } catch (error) {
        const wasCancelled = isCancellation(error) || cancelled;
        if (toolKind(call.toolName) === 'write') {
          return resolveByReadback(call, wasCancelled);
        }
        return wasCancelled
          ? { kind: 'cancelled', effect: 'none' }
          : { kind: 'failed', code: 'tool-activity-failed', effect: 'none' };
      }
      // A mutating tool whose effect is unproven is resolved by readback, never assumed.
      if (outcome.kind === 'unknown' && toolKind(call.toolName) === 'write') {
        return resolveByReadback(call, cancelled);
      }
      return outcome;
    },
    now: () => Date.now(),
    isCancelled: () => cancelled,
  };

  const deadlineAt = Date.now() + input.deadlineMs;
  const outcome = await runTurn(
    { manifest: input.manifest, instructions: input.instructions },
    {
      taskId: input.taskId,
      runId: input.runId,
      turnId: input.turnId,
      mission: input.mission,
      userInput: input.userInput,
      scopeRef: input.scopeRef,
      limits: { ...fixtureTurnLimits(deadlineAt), ...input.limits },
    },
    ports,
  );
  // Only the owner (the Run that opened the task) closes; a replacement Run observed `existing`.
  const closed =
    opened.kind === 'opened'
      ? await CancellationScope.nonCancellable(() =>
          control.closeAgentOperation({
            taskId: input.taskId,
            reason: `turn:${outcome.code}`,
          }),
        )
      : undefined;
  return {
    operationRef,
    open: opened.kind,
    operationId,
    outcome,
    ...(closed === undefined ? {} : { closed }),
    historySize: workflowInfo().historySize,
  };
}

export async function agentTurnWorkflow(
  input: AgentTurnInput,
): Promise<AgentTurnResult> {
  return executeAgentTurn(input);
}
