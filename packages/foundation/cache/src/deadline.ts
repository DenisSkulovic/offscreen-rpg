import type { RedisClient } from './client.js';

const deadlineMs = 100;

export class RedisDeadlineError extends Error {
  constructor() {
    super('Redis caller deadline exceeded');
    this.name = 'RedisDeadlineError';
  }
}

/**
 * Give one nonblocking, optional command a 100 ms caller deadline. On expiry the caller is released with
 * {@link RedisDeadlineError} and the command is aborted; a command already sent may still execute, so a
 * timeout never proves a write did not happen. No retries. Native errors and synchronous dispatch
 * failures propagate unchanged.
 */
export async function withRedisDeadline<T>(
  client: RedisClient,
  command: (redis: RedisClient) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new RedisDeadlineError());
      controller.abort();
    }, deadlineMs);
  });
  try {
    return await Promise.race([
      command(client.withAbortSignal(controller.signal)),
      expired,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
