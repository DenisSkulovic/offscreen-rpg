import { z } from 'zod';

const invalidMessage = 'Invalid REDIS_URL configuration';

// Non-empty, no whitespace or control characters, no query or fragment delimiter (even an empty one).
const redisUrlText = z
  .string()
  .min(1)
  .regex(/^[^\s\p{Cc}?#]+$/u);

const noControlCharacters = /^[^\p{Cc}]*$/u;

function invalid(): never {
  throw new Error(invalidMessage);
}

/**
 * Parse the Redis connection setting once, at the host. Only `undefined` means the cache is disabled;
 * any other value must be a complete, authenticated, explicit-port `redis:` or `rediss:` URL for database 0.
 * The original string is returned for the SDK; errors never carry the input or a cause.
 */
export function readRedisConfig(env: {
  readonly REDIS_URL?: string;
}): { url: string } | undefined {
  const raw = env.REDIS_URL;
  if (raw === undefined) {
    return undefined;
  }
  const text = redisUrlText.safeParse(raw);
  if (!text.success) {
    return invalid();
  }

  let url: URL;
  let user: string;
  let password: string;
  try {
    url = new URL(text.data);
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
  } catch {
    return invalid();
  }

  const port = Number(url.port);
  if (
    (url.protocol !== 'redis:' && url.protocol !== 'rediss:') ||
    url.hostname === '' ||
    !/^[0-9]+$/.test(url.port) ||
    port < 1 ||
    port > 65535 ||
    (url.pathname !== '' && url.pathname !== '/0') ||
    user === '' ||
    user === 'default' ||
    password === '' ||
    !noControlCharacters.test(user) ||
    !noControlCharacters.test(password)
  ) {
    return invalid();
  }
  return { url: text.data };
}
