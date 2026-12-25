export interface RedisConfig {
  readonly url: string;
}

interface RedisEnv {
  readonly REDIS_URL?: string;
}

/** Not empty, and no whitespace, control character or start of a query or fragment. */
const PLAIN_URL_TEXT = /^[^\s\p{Cc}?#]+$/u;
const CONTROL_CHARACTER = /\p{Cc}/u;
const PROTOCOLS = ['redis:', 'rediss:'];

/** The Redis connection setting, which a host reads once; `undefined` means no Redis (CA-1). */
export function findRedisConfig(env: RedisEnv): RedisConfig | undefined {
  const url = env.REDIS_URL;
  if (url === undefined) {
    return undefined;
  }
  if (!PLAIN_URL_TEXT.test(url) || !isRedisUrl(url)) {
    throw new Error('Invalid REDIS_URL configuration');
  }
  return { url };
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
    PROTOCOLS.includes(url.protocol) &&
    url.hostname !== '' &&
    url.port !== '0' &&
    (url.pathname === '' || url.pathname === '/0') &&
    user !== '' &&
    user !== 'default' &&
    password !== '' &&
    !CONTROL_CHARACTER.test(user + password)
  );
}
