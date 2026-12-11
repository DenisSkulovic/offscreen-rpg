// Design specimen: real nested turn core, synthetic public data and effect facts only.
import {
  condition,
  defineQuery,
  defineSignal,
  proxyActivities,
  setHandler,
  workflowInfo,
} from '@temporalio/workflow';
import { fixtureTurnLimits, runTurn } from '@offscreen/agents/turn';
import type {
  ExecutionDefinition,
  StepObservation,
  StepRequest,
  ToolOutcome,
} from '@offscreen/agents/turn';

export type Mode = 'normal' | 'lost' | 'unknown';
export type StepInput = { taskId: string; request: StepRequest; mode: Mode };
interface Activities {
  open(taskId: string): Promise<void>;
  generate(input: StepInput): Promise<StepObservation>;
  readback(input: StepInput): Promise<StepObservation | null>;
  read(taskId: string, key: string): Promise<ToolOutcome>;
  close(taskId: string): Promise<'closed' | 'held'>;
}
const a = proxyActivities<Activities>({
  startToCloseTimeout: '8 seconds',
  scheduleToCloseTimeout: '12 seconds',
  retry: { maximumAttempts: 1 },
});
const progress = defineQuery<{ paused: boolean; runId: string }>('progress');
const resume = defineSignal('resume');
const READ = 'read_doc_v1';
const RESEARCH = 'research_v1';
const executionDefinition = (child: boolean): ExecutionDefinition => ({
  tools: [
    {
      name: child ? READ : RESEARCH,
      version: '1',
      kind: child ? 'read' : 'write',
      digest: 'a'.repeat(64),
      bytes: 100,
    },
  ],
  terminal: child ? 'object' : 'text',
  limits: { maxSteps: 2, maxToolCalls: 1 },
});
export async function nestedProbe(taskId: string, mode: Mode) {
  const runId = workflowInfo().runId;
  let paused = false;
  let resumed = false;
  let uncertain = false;
  let used = 0;
  let childCode: string | undefined;
  let childCleanup: string | undefined;
  setHandler(progress, () => ({ paused, runId }));
  setHandler(resume, () => {
    resumed = true;
  });
  const deadlineAt = Date.now() + 60_000;
  const now = () => Date.now();
  const isCancelled = () => false; // cancellation is covered by offline fixture, not this native discriminator
  await a.open(taskId);
  async function generateStep(request: StepRequest): Promise<StepObservation> {
    if (
      used >= 4 ||
      workflowInfo().historySize > 1_048_576 ||
      workflowInfo().continueAsNewSuggested
    ) {
      return { kind: 'refused', code: 'capacity-limit' };
    }
    used++;
    const input = { taskId, request, mode };
    try {
      return await a.generate(input);
    } catch {
      // Test-only owner readback. Never execute generate a second time for this key.
      let recovered: StepObservation | null = null;
      try {
        recovered = await a.readback(input);
      } catch {
        /* absence of proof is not no effect */
      }
      if (recovered !== null) return recovered;
      uncertain = true;
      return { kind: 'unknown', code: 'fixture-unresolved' };
    }
  }
  const definition = (child: boolean) => ({
    ...executionDefinition(child),
    instructions: child ? 'Research only.' : 'Write.',
  });
  const admitted = (child: boolean, turnId: string) => ({
    taskId,
    runId,
    turnId,
    mission: child ? 'Find the lamp.' : 'Write the passage.',
    userInput: child ? 'Find the color.' : 'PARENT_PRIVATE_FIXTURE',
    scopeRef: child ? 'scope-child' : 'scope-root',
    completedTurns: [],
    limits: {
      ...fixtureTurnLimits(deadlineAt - (child ? 2000 : 0)),
      maxSteps: 2,
      maxToolAttempts: 1,
    },
  });
  const parent = await runTurn(definition(false), admitted(false, 'parent'), {
    generateStep,
    now,
    isCancelled,
    async invokeTool(call) {
      if (call.toolName !== RESEARCH || used !== 1)
        return { kind: 'denied', code: 'fixture-refused', effect: 'none' };
      const child = await runTurn(
        definition(true),
        admitted(true, `${call.effectKey}:child`),
        {
          generateStep,
          now,
          isCancelled,
          async invokeTool(childCall) {
            const result = await a.read(taskId, childCall.effectKey);
            if (result.kind === 'ok' && mode === 'normal') {
              // Durable boundary after a completed Activity, not an actual product wait stage.
              paused = true;
              await condition(() => resumed);
              paused = false;
            }
            return result;
          },
        },
      );
      childCode = child.code;
      childCleanup = child.cleanup;
      if (uncertain)
        return { kind: 'unknown', recoveryRef: `recover:${call.effectKey}` };
      if (
        child.code !== 'ok' ||
        JSON.stringify(child.object) !==
          JSON.stringify({ finding: 'blue', ref: 'v7' })
      ) {
        return {
          kind: 'failed',
          effect: 'applied',
          code: 'fixture-report-refused',
        };
      }
      return { kind: 'ok', output: child.object! };
    },
  });
  const closed = await a.close(taskId);
  return { parent, childCode, childCleanup, runId, used, closed };
}
