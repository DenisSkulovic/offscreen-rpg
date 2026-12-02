import { Worker } from '@temporalio/worker';
import { AiSdkPlugin } from '@temporalio/vercel-ai-sdk';
import { createFixturePlugin } from '../test/fixtures/model.mjs';
import { FIXTURE } from '../test/fixtures/scenarios.mjs';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function named(summary, name) {
  return summary.scheduled.filter((item) => item.name === name);
}

/** WorkflowTaskCompleted must be strictly after the tool ActivityTaskCompleted, with no later model schedule. */
export function toolCompletionSettled(summary) {
  const tools = named(summary, 'runSyntheticTool');
  if (tools.length !== 1) return false;
  const completion = summary.completions.find((item) => String(item.scheduledEventId) === String(tools[0].eventId));
  if (!completion) return false;
  const taskAfter = summary.workflowTaskCompleted.some((eventId) => Number(eventId) > Number(completion.eventId));
  const laterModel = named(summary, 'invokeModel').some((item) => Number(item.eventId) > Number(completion.eventId));
  return taskAfter && !laterModel;
}

function missionScoped(list, workflowId, runId) {
  return (list ?? []).filter((item) => item.workflowId === workflowId && (!runId || item.runId === runId));
}

/**
 * M01 exact proof: the final run is the initial run, and across both generations that run has exactly two model starts
 * and one completed tool; all schedules and completions seen before the restart survive and generation 2 ran no tool.
 */
export function assertRestartProof({ initialRunId, before, final, first, second }) {
  assert(typeof initialRunId === 'string' && initialRunId !== '', 'initial run id');
  assert(before.runId === initialRunId && final.runId === initialRunId, 'restart run id changed');
  const all = [...first, ...second].filter((item) => item.workflowId === final.workflowId && item.runId === initialRunId);
  assert(all.length === first.length + second.length, 'restart observation run scope');
  const modelStarts = all.filter((item) => item.kind === 'model' && item.phase === 'started').length;
  const toolCompleted = all.filter((item) => item.kind === 'tool' && item.phase === 'completed').length;
  assert(modelStarts === 2, `restart model starts ${modelStarts}`);
  assert(toolCompleted === 1, `restart tool completions ${toolCompleted}`);
  assert(second.every((item) => item.kind !== 'tool'), 'worker2 tool');
  assert(first.some((item) => item.kind === 'tool'), 'worker1 effects');
  const finalSchedules = new Set(final.scheduled.map((item) => String(item.eventId)));
  const finalCompletions = new Set(final.completions.map((item) => String(item.eventId)));
  assert(before.scheduled.every((item) => finalSchedules.has(String(item.eventId))), 'restart schedules lost');
  assert(before.completions.every((item) => finalCompletions.has(String(item.eventId))), 'restart completions lost');
}

/** Replay the exact completed owned execution, preserving identity-dependent admission. */
export async function replayCompletedMission(harness, completedP1, replayHistory = (...args) => Worker.runReplayHistory(...args)) {
  const active = (operation, ms, label) => harness.awaitActive(operation, ms, label);
  assert(typeof completedP1?.workflowId === 'string' && completedP1.workflowId !== '' &&
    typeof completedP1?.runId === 'string' && completedP1.runId !== '', 'completed P1 identity is required');
  const { workflowId, runId } = completedP1;
  const prior = harness.handle(workflowId);
  const described = await active(prior.describe(), 20000, 'describe');
  assert(described.workflowId === workflowId && described.runId === runId &&
    described.status?.name === 'COMPLETED', 'replay completed identity');
  const history = await active(prior.fetchHistory(), 20000, 'history');
  const replayObservations = [];
  const replayFixture = createFixturePlugin(replayObservations, () => null);
  await replayHistory({
    workflowsPath: harness.workflowsPath,
    plugins: [
      new AiSdkPlugin({
        modelProvider: replayFixture.modelProvider,
        download: replayFixture.download,
      }),
    ],
  }, history, workflowId);
  assert(replayObservations.length === 0, 'replay dispatched work');
  return { workflowId, runId, historyEventCount: history.events.length, observations: replayObservations.length };
}

export async function runRecovery(harness, completedP1) {
  const active = (operation, ms, label) => harness.awaitActive(operation, ms, label);
  const cases = [];
  try {
    cases.push({ name: 'replay', status: 'pass', ...await replayCompletedMission(harness, completedP1) });
  } catch (error) {
    const evidence = harness.failureEvidence ? await harness.failureEvidence(error) : { message: String(error?.message ?? 'failed') };
    // Generic failureEvidence may describe the last scenario, not the replay target.
    cases.push({ name: 'replay', status: 'fail', message: evidence.message,
      errorName: evidence.errorName, hostFailure: evidence.hostFailure,
      workflowId: completedP1?.workflowId, runId: completedP1?.runId });
    return { cases };
  }

  try {
    const generationBefore = harness.generations().length;
    harness.bindTraceCase?.('fresh-worker');
    const started = await harness.startMission(
      'researcher',
      'E1_RESTART',
      ['readDocument'],
      3,
      'hold-after-tool',
    );
    const described = await active(started.handle.describe(), 20000, 'describe');
    await harness.waitFor(async () => toolCompletionSettled(await harness.history(started.handle)), 20000);
    const before = await harness.history(started.handle);
    const firstObservations = missionScoped(harness.generations()[generationBefore - 1], described.workflowId, described.runId);
    await harness.stopWorker();
    await harness.startWorker();
    await active(started.handle.signal('e1-release'), 20000, 'signal');
    const outcome = await active(started.handle.result(), 35000, 'result');
    const summary = await harness.history(started.handle);
    const secondObservations = missionScoped(harness.generations().at(-1), described.workflowId, described.runId);
    assert(outcome.status === 'completed' && outcome.text === FIXTURE.researcherAnswer, 'restart answer');
    assert(named(summary, 'invokeModel').length === 2 && named(summary, 'runSyntheticTool').length === 1, 'restart counts');
    const completedTools = summary.completions.filter((item) =>
      named(summary, 'runSyntheticTool').some((scheduled) => String(scheduled.eventId) === String(item.scheduledEventId)),
    );
    assert(completedTools.length === 1, 'tool completed once');
    assertRestartProof({
      initialRunId: described.runId,
      before,
      final: summary,
      first: firstObservations,
      second: secondObservations,
    });
    cases.push({
      name: 'fresh-worker',
      status: 'pass',
      counts: summary.counts,
      workflowId: started.workflowId,
      runId: summary.runId,
      historyEventCount: summary.eventCount,
    });
  } catch (error) {
    const evidence = harness.failureEvidence ? await harness.failureEvidence(error) : { message: String(error?.message ?? 'failed') };
    cases.push({ name: 'fresh-worker', status: 'fail', ...evidence });
  }
  return { cases };
}
