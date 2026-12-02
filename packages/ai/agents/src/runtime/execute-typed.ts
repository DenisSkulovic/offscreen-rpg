import {
  CancellationScope,
  isCancellation,
  log,
  workflowInfo,
} from '@temporalio/workflow';
import { generateTypedMission } from '../loop/generate-typed.js';
import {
  admitTypedMission,
  type TypedExecutionBindings,
  type TypedMissionOutcomeV1,
} from '../missions/typed-contracts.js';

/** Source specimen workflow type for native E1 typed qualification. */
export const TYPED_INFERENCE_WORKFLOW_TYPE = 'typedInferenceMission' as const;

/** Source specimen task queue; not the legacy synthetic queue. */
export const TYPED_FIXTURE_TASK_QUEUE = 'if-e1-typed-fixture' as const;

function denied(
  code: string,
  steps = 0,
  toolCalls = 0,
): TypedMissionOutcomeV1 {
  return { status: 'denied', code, steps, toolCalls };
}

function failed(
  code: string,
  steps: number,
  toolCalls: number,
): TypedMissionOutcomeV1 {
  return { status: 'failed', code, steps, toolCalls };
}

function safeLog(event: string, payload: Record<string, unknown>): void {
  try {
    log.info(event, payload);
  } catch {
    // Logging must not change the mission result.
  }
}

async function rethrowCancellation(error?: unknown): Promise<void> {
  const scope = CancellationScope.current();
  if (scope.consideredCancelled) await scope.cancelRequested;
  if (error !== undefined && isCancellation(error)) throw error;
}

function terminalFromGenerate(
  result: Awaited<ReturnType<typeof generateTypedMission>>,
): TypedMissionOutcomeV1 {
  if (result.ok) {
    return {
      status: 'completed',
      value: result.value,
      steps: result.steps,
      toolCalls: result.toolCalls,
    };
  }
  const code = result.code;
  if (
    code === 'tool-not-allowed' ||
    code === 'invalid-tool-input' ||
    code === 'tool-limit'
  ) {
    return denied(code, result.steps, result.toolCalls);
  }
  return failed(code, result.steps, result.toolCalls);
}

/** Workflow entry for the versioned typed recipe path. */
export async function executeTypedMission(
  raw: unknown,
  rawBindings: unknown,
): Promise<TypedMissionOutcomeV1> {
  const workflowId = workflowInfo().workflowId;
  try {
    safeLog('typed-mission-start', {
      workflowId,
      workflowType: TYPED_INFERENCE_WORKFLOW_TYPE,
      taskQueue: TYPED_FIXTURE_TASK_QUEUE,
    });
  } catch {
    // Logging must not change the mission result.
  }
  const admission = admitTypedMission(raw, workflowId, rawBindings);
  if (!admission.ok) {
    const outcome = denied(admission.code);
    safeLog('typed-mission-terminal', {
      workflowId,
      status: 'denied',
      code: admission.code,
    });
    return outcome;
  }
  const bindings: TypedExecutionBindings = admission.bindings;
  try {
    const generated = await generateTypedMission({
      mission: admission.mission,
      bindings,
      prompt: admission.mission.input,
    });
    const outcome = terminalFromGenerate(generated);
    safeLog('typed-mission-terminal', {
      workflowId,
      status: outcome.status,
      steps: outcome.steps,
      toolCalls: outcome.toolCalls,
      ...(outcome.status !== 'completed' ? { code: outcome.code } : {}),
    });
    return outcome;
  } catch (error) {
    await rethrowCancellation(error);
    const outcome = failed('execution-failed', 0, 0);
    safeLog('typed-mission-terminal', {
      workflowId,
      status: 'failed',
      code: 'execution-failed',
    });
    return outcome;
  }
}