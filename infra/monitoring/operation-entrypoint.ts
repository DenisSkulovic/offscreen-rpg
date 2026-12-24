// Records one command of this repository as an operation of the workstation monitor.
import {
  OperationEventWriter,
  type OperationResult,
  type OperationWriterOptions,
} from './operation-event.ts';

const PARENT = 'OFFSCREEN_MONITOR_OPERATION_ID';

/** How a command ended, as far as its operation records it. */
export interface CommandOutcome {
  readonly exitCode: number;
  readonly refused?: boolean;
}

function resultOf({ exitCode, refused }: CommandOutcome): OperationResult {
  if (exitCode === 0) {
    return 'success';
  }
  if (refused) {
    return 'refused';
  }
  // A shell's exit code for an interrupted command.
  return exitCode === 130 ? 'cancelled' : 'failure';
}

/** Runs `body` inside an operation; operations that it or its child processes begin name this one. */
export function runTrackedEntrypoint<T extends CommandOutcome>(
  name: string,
  body: () => T,
  options: OperationWriterOptions = {},
): T {
  const operation = new OperationEventWriter({
    skipGit: true,
    ...options,
  }).begin(name);
  if (!operation) {
    return body();
  }
  const outer = process.env[PARENT];
  process.env[PARENT] = operation.operationId;
  try {
    const outcome = body();
    const result = resultOf(outcome);
    if (result === 'success') {
      operation.finish(result);
    } else {
      operation.fail(result);
    }
    return outcome;
  } catch (error) {
    operation.fail('failure');
    throw error;
  } finally {
    if (outer === undefined) {
      Reflect.deleteProperty(process.env, PARENT);
    } else {
      process.env[PARENT] = outer;
    }
  }
}
