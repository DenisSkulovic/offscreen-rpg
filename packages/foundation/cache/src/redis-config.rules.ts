// Non-empty, no whitespace or control character, no query or fragment delimiter (even an empty one).
const plainUrlText = /^[^\s\p{Cc}?#]+$/u;
const controlCharacter = /\p{Cc}/u;
const schemes = ['redis:', 'rediss:'];

/**
 * Parse the Redis connection setting once, at the host. Only `undefined` means no Redis; any other
 * value must be an authenticated `redis:` or `rediss:` URL for database 0. Without a port the SDK uses
 * 6379. The original string is returned for the SDK; errors never carry the input or a cause.
 */
export function readRedisConfig(env: {
  readonly REDIS_URL?: string;
}): { url: string } | undefined {
  const raw = env.REDIS_URL;
  if (raw === undefined) {
    return undefined;
  }
  if (!plainUrlText.test(raw) || !isRedisUrl(raw)) {
    throw new Error('Invalid REDIS_URL configuration');
  }
  return { url: raw };
}

function isRedisUrl(text: string): boolean {
  let url: URL;
  let user: string;
  let password: string;
  try {
    // The parser also refuses a port that is not a number up to 65535.
    url = new URL(text);
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
  } catch {
    return false;
  }
  return (
    schemes.includes(url.protocol) &&
    url.hostname !== '' &&
    url.port !== '0' &&
    (url.pathname === '' || url.pathname === '/0') &&
    user !== '' &&
    user !== 'default' &&
    password !== '' &&
    !controlCharacter.test(user + password)
  );
}
