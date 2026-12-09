// One attempt (DUR §6–§9). The database decides what happened: the Workflow's own view of the
// turn only names a failure code. Paid and tool Activities run once; control Activities are
// idempotent and retry within a bound.
import {
  ActivityCancellationType,
  CancellationScope,
  proxyActivities,
  workflowInfo,
} from '@temporalio/workflow';
import type { StepObservation, TurnPorts } from '@offscreen/agents/turn';
import type { SkippedCall, StoryPlayActivities } from '../activities/types.js';
import type { ReadObservation } from '../writing/tools/read-observations.js';
import { runWriterTurn, WRITER_EXECUTION } from '../writing/run.js';

const control = proxyActivities<StoryPlayActivities>({
  startToCloseTimeout: '5 minutes',
  retry: {
    maximumAttempts: 5,
    initialInterval: '1 second',
    nonRetryableErrorTypes: ['story_play_authority_denied'],
  },
});
const generation = proxyActivities<StoryPlayActivities>({
  startToCloseTimeout: '10 minutes',
  heartbeatTimeout: '30 seconds',
  retry: { maximumAttempts: 1 },
  cancellationType: ActivityCancellationType.WAIT_CANCELLATION_COMPLETED,
});
const tools = proxyActivities<StoryPlayActivities>({
  startToCloseTimeout: '2 minutes',
  heartbeatTimeout: '30 seconds',
  retry: { maximumAttempts: 1 },
  cancellationType: ActivityCancellationType.WAIT_CANCELLATION_COMPLETED,
});

const utf8Bytes = (value: unknown): number =>
  new TextEncoder().encode(JSON.stringify(value)).length;

export async function attemptWorkflow({
  attemptId,
}: {
  readonly attemptId: string;
}): Promise<void> {
  let cancelled = false;
  CancellationScope.current().cancelRequested.catch(() => {
    cancelled = true;
  });
  const settle = <T>(run: () => Promise<T>): Promise<T> =>
    CancellationScope.nonCancellable(run);
  const abandon = (failureCode: string): Promise<void> =>
    settle(() => control.abandon({ attemptId, failureCode }));

  let bound;
  try {
    bound = await control.bind({ attemptId });
  } catch {
    await abandon('bind_failed');
    return;
  }
  if (bound.kind === 'refused') {
    await abandon(bound.reason);
    return;
  }
  const { storyId, turnId, definition } = bound;
  const ids = { storyId, attemptId };
  const toolOf = new Map(definition.manifest.tools.map((t) => [t.name, t]));
  /** Every proposed call in order: the effect key of call `n` is `<turnId>:e<n>`. */
  const proposed: { toolName: string; input: unknown }[] = [];
  let failureCode: string | undefined;
  /** What the writer has read, as of the last tool result received. Tool calls run one at a time. */
  let observations: readonly ReadObservation[] = [];

  const generate = async (
    request: Parameters<TurnPorts['generateStep']>[0],
  ): Promise<StepObservation> => {
    for (let attempt = 1; attempt <= WRITER_EXECUTION.maxStepTries; attempt++) {
      if (cancelled) {
        return { kind: 'cancelled', code: 'workflow-cancelled' };
      }
      try {
        return await generation.generateStep({
          ...ids,
          request,
          try: attempt,
        });
      } catch {
        // Read only: what the database holds decides, never the Activity's failure.
        const step = { ...ids, stepId: request.stepId };
        const found = await settle(() => control.recoverStep(step));
        if (found.kind === 'unsent') {
          const released = await settle(() =>
            control.releaseStep({ ...step, try: found.try }),
          );
          if (released.kind === 'released') {
            continue;
          }
          return { kind: 'unknown', code: 'generation-unresolved' };
        }
        if (found.kind === 'unknown') {
          return { kind: 'unknown', code: 'generation-unresolved' };
        }
        if (found.kind === 'content-erased') {
          return { kind: 'failed', code: 'content-erased' };
        }
        if (found.kind === 'terminal') {
          if (found.result !== undefined) {
            return JSON.parse(found.result) as StepObservation;
          }
          const kind =
            found.status === 'refused' || found.status === 'cancelled'
              ? found.status
              : 'failed';
          return { kind, code: found.reason ?? 'generation-failed' };
        }
        return { kind: 'failed', code: 'generation-activity-failed' };
      }
    }
    return { kind: 'failed', code: 'released_unsent' };
  };

  const ports: TurnPorts = {
    async generateStep(request) {
      const exposed = new Set(request.exposure);
      const inputBytes =
        utf8Bytes([request.instructions, request.messages]) +
        definition.manifest.tools.reduce(
          (sum, t) => sum + (exposed.has(t.name) ? t.bytes : 0),
          0,
        );
      const info = workflowInfo();
      let over: 'context_over_budget' | 'history_budget' | undefined;
      if (inputBytes > WRITER_EXECUTION.maxStepInputBytes) {
        over = 'context_over_budget';
      } else if (
        info.continueAsNewSuggested ||
        info.historySize > WRITER_EXECUTION.maxHistoryBytes
      ) {
        over = 'history_budget';
      }
      if (over !== undefined) {
        failureCode = over;
        return { kind: 'refused', code: 'context-limit' };
      }
      const observed = await generate(request);
      if (observed.kind === 'proposals') {
        proposed.push(...observed.calls);
      } else if (observed.kind !== 'answer') {
        failureCode = observed.code;
      }
      return observed;
    },
    async invokeTool(call) {
      const input = { ...ids, call, observations };
      try {
        const result = await (call.toolName === 'submit_proposal'
          ? tools.seal(input)
          : tools.invokeTool(input));
        observations = result.observations;
        return result.outcome;
      } catch {
        // A lost read has no effect; a lost write is held until the close reads the rows.
        return toolOf.get(call.toolName)?.kind === 'read'
          ? { kind: 'failed', code: 'tool-activity-failed', effect: 'none' }
          : { kind: 'unknown', recoveryRef: `recover:${call.effectKey}` };
      }
    },
    now: () => Date.now(),
    isCancelled: () => cancelled,
  };

  let notInvoked: readonly string[] = [];
  try {
    const outcome = await runWriterTurn(ports, bound, {
      taskId: attemptId,
      runId: workflowInfo().runId,
      turnId,
      deadlineAt: bound.deadlineAt,
    });
    failureCode ??= outcome.code;
    notInvoked = outcome.notInvoked;
  } catch {
    failureCode ??= 'turn_failed';
  }

  const skipped = notInvoked.flatMap((effectKey): SkippedCall[] => {
    const call = proposed[Number(effectKey.slice(`${turnId}:e`.length))];
    const tool = call && toolOf.get(call.toolName);
    return call && tool
      ? [{ effectKey, ...call, toolVersion: tool.version }]
      : [];
  });
  const closed = await settle(async () => {
    if (skipped.length > 0) {
      try {
        await control.recordNotInvoked({ attemptId, calls: skipped });
      } catch {
        // Bookkeeping only: it must not keep the operation open.
      }
    }
    return control.closeFinance({
      attemptId,
      outcome: { failureCode: failureCode ?? 'turn_failed' },
    });
  });
  // The stored status decides, so a seal whose acknowledgement was lost still publishes.
  if (closed.kind !== 'sealed') {
    return;
  }
  const published = await settle(() => control.publish({ attemptId }));
  if (
    published.kind === 'published' &&
    bound.purpose === 'initialization' &&
    bound.openingPolicy === 'continue'
  ) {
    const initializationAdmissionId = bound.admissionId;
    await settle(() => control.admitOpening({ initializationAdmissionId }));
  }
}
