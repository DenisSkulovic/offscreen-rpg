import { Worker, type ReplayWorkerOptions } from '@temporalio/worker';
import type { DataConverter } from '@temporalio/common';

/** Replays a recorded history through the same data converter the Worker used; rejects on decode or determinism failure. */
export async function replayWithConverter(options: {
  workflowsPath: string;
  history: Parameters<typeof Worker.runReplayHistory>[1];
  dataConverter: DataConverter;
  replayOptions?: Omit<ReplayWorkerOptions, 'workflowsPath' | 'dataConverter'>;
}): Promise<void> {
  const { workflowsPath, dataConverter, history, replayOptions } = options;
  await Worker.runReplayHistory(
    { ...replayOptions, workflowsPath, dataConverter },
    history,
  );
}
