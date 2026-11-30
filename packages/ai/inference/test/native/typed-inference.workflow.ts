// IF-E1-16 T03: harness-only native fixture Workflow. Not part of the production tsconfig (include: src/**).
// Imports only the Workflow SDK and the agent-core workflow entry.
import {
  ActivityCancellationType,
  ApplicationFailure,
  condition,
  defineSignal,
  proxyActivities,
  setHandler,
} from '@temporalio/workflow';
import { executeTypedMission } from '@offscreen/agent-core/workflow';

const release = defineSignal('if-e1-release');
const continueSignal = defineSignal('if-e1-continue');

/** Trusted static recipe; must equal the canonical E1 registry (proved by the contract-closure test). */
const MODEL_ID = 'openrouter:gpt-4o-mini-openai-e1';
const INSTRUCTIONS = {
  'direct.v1': 'Return one JSON object with the answer field. Do not call tools.',
  'read-then-result.v1':
    'Call read_source exactly once. Use its result to return one JSON object with the answer field.',
} as const;

type RecipeId = keyof typeof INSTRUCTIONS;
type ReadRequest = { missionId: string; toolName: 'read_source'; input: { id: string } };

const activities = proxyActivities<{
  dispatchRead(request: ReadRequest): Promise<string>;
}>({
  startToCloseTimeout: '10s',
  retry: { maximumAttempts: 1 },
  cancellationType: ActivityCancellationType.WAIT_CANCELLATION_COMPLETED,
});

type TestControl = 'hold-after-tool';

function assertControl(control: unknown): asserts control is TestControl | undefined {
  if (control !== undefined && control !== 'hold-after-tool') {
    throw ApplicationFailure.create({
      message: 'unrecognized-test-control',
      type: 'unrecognized-test-control',
      nonRetryable: true,
    });
  }
}

/** Harness-only Workflow. The control is not mission input. */
export async function typedInferenceMission(
  raw: unknown,
  testControl?: unknown,
): Promise<unknown> {
  assertControl(testControl);
  let released = false;
  let continued = false;
  // Installed before any model work; deterministic condition below.
  setHandler(release, () => {
    released = true;
  });
  setHandler(continueSignal, () => {
    continued = true;
  });
  await condition(() => released);

  const recipeId: RecipeId =
    (raw as { recipeId?: unknown } | null)?.recipeId === 'read-then-result.v1'
      ? 'read-then-result.v1'
      : 'direct.v1';
  const bindings: Record<string, unknown> = {
    recipeId,
    modelId: MODEL_ID,
    instructions: INSTRUCTIONS[recipeId],
  };
  if (recipeId === 'read-then-result.v1') {
    bindings.dispatchRead = async (request: ReadRequest): Promise<string> => {
      const result = await activities.dispatchRead(request);
      if (testControl === 'hold-after-tool') await condition(() => continued);
      return result;
    };
  }
  return executeTypedMission(raw, bindings);
}
