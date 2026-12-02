import type { AuthConfig } from '../modules/auth/config.js';

/**
 * D08 development-fixture binding (D08-E1-02 A3). Optional and never enabled by
 * default: absence of every reserved D08 variable yields null; any partial or
 * invalid selection throws a static error. Deliberately not a fixed identity.
 */
export type D08Binding = Readonly<{
  slotId: string;
  namespace: string;
  origin: string;
  cookieName: string;
  alphaAccountId: string;
  betaAccountId: string;
}>;

const RESERVED = [
  'OFFSCREEN_D08_API_FIXTURE',
  'OFFSCREEN_D08_API_NAMESPACE',
  'OFFSCREEN_D08_API_GAME_PORT',
] as const;

const MAX_FIXTURE_BYTES = 4096;
const MAX_ID_BYTES = 128;
const SLOT = /^dev-([1-9][0-9]*)$/;
const PORT = /^[1-9][0-9]{0,4}$/;
// Intentional: reject any control character in the closed fixture grammar.
// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u001f\u007f-\u009f]/;
const LONE_SURROGATE =
  /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

function refuse(): never {
  throw new Error('Invalid D08 API binding configuration');
}

function validId(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) return false;
  if (LONE_SURROGATE.test(value) || CONTROLS.test(value)) return false;
  return Buffer.byteLength(value, 'utf8') <= MAX_ID_BYTES;
}

export function readD08Binding(
  env: Readonly<Record<string, string | undefined>>,
  authConfig: Pick<AuthConfig, 'origin' | 'cookiePrefix'>,
): D08Binding | null {
  if (RESERVED.every((key) => env[key] === undefined)) return null;
  if (env.NODE_ENV !== 'development') refuse();
  if (env.OFFSCREEN_DEV_WATCHED_COMPILATION !== '1') refuse();
  const slotEnv = env.OFFSCREEN_DEV_SLOT;
  const slotMatch = typeof slotEnv === 'string' ? SLOT.exec(slotEnv) : null;
  if (!slotEnv || !slotMatch) refuse();
  const slotId = slotEnv;
  const raw = env.OFFSCREEN_D08_API_FIXTURE;
  if (
    typeof raw !== 'string' ||
    Buffer.byteLength(raw, 'utf8') > MAX_FIXTURE_BYTES
  ) {
    refuse();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return refuse();
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    refuse();
  const fixture = parsed as Record<string, unknown>;
  const {
    version,
    slotId: fixtureSlot,
    alphaAccountId,
    betaAccountId,
  } = fixture;
  if (version !== 1 || fixtureSlot !== slotId) refuse();
  if (!validId(alphaAccountId) || !validId(betaAccountId)) refuse();
  if (alphaAccountId === betaAccountId) refuse();
  // Closed, ordered, compact canonical form; rejects extras, duplicates, whitespace.
  if (
    JSON.stringify({ version: 1, slotId, alphaAccountId, betaAccountId }) !==
    raw
  ) {
    refuse();
  }
  if (env.OFFSCREEN_D08_API_NAMESPACE !== `offscreen-${slotId}`) refuse();
  const port = env.OFFSCREEN_D08_API_GAME_PORT;
  if (typeof port !== 'string' || !PORT.test(port) || Number(port) > 65535)
    refuse();
  const origin = `http://127.0.0.1:${port}`;
  if (authConfig.origin !== origin) refuse();
  if (authConfig.cookiePrefix !== slotId) refuse();
  return Object.freeze({
    slotId,
    namespace: `offscreen-${slotId}`,
    origin,
    cookieName: `${slotId}.session_token`,
    alphaAccountId,
    betaAccountId,
  });
}
