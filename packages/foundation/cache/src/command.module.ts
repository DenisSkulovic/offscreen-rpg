import { CommandDurations } from './command-durations.client.js';
import { CommandClient } from './command.client.js';
import type { RedisClient } from './command.client.js';
import type { RedisReport } from './connection-report.state.js';

/** The SDK announces on channels of the whole process, so one watch records every client once. */
let stopWatching: (() => void) | undefined;

/**
 * A command client that is not connected; the host connects it and destroys it. The first call also
 * starts recording command durations, so the host starts its telemetry before it (CA-61).
 */
export function createRedisClient(
  url: string,
  report: (word: RedisReport) => undefined,
): RedisClient {
  stopWatching ??= new CommandDurations().watch();
  return new CommandClient(url, report).createDisconnected();
}
