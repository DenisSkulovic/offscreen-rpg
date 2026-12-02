/**
 * Pure D08 fixture web binding and effective-route matcher.
 * No `server-only` marker: `next.config.ts` and `proxy.ts` import it. Never import from client code.
 * Origins derive only from the validated dev-slot profile; never from the flag or caller.
 */
import { resolveRuntimeBinding, type WebProfileEnv } from './web-profile';

export type D08WebBinding = {
  readonly slotId: string;
  readonly origin: string;
};

const MAX_FLAG_BYTES = 4096;
const SLOT_PATTERN = /^dev-[1-9][0-9]*$/;

const D08_API_ROUTES: Readonly<Record<string, 'GET' | 'POST'>> = {
  '/api/application/v1/fixtures/alpha': 'GET',
  '/api/application/v1/fixtures/beta': 'GET',
  '/api/application/v1/fixtures/compute': 'POST',
};

/** The three exact literal targets, in rewrite order. */
export const D08_API_PATHS: readonly string[] = Object.keys(D08_API_ROUTES);

/**
 * Selected binding or null. Null for absent flag, any malformed/non-canonical flag, slot mismatch,
 * or any profile other than a valid dev-slot binding with browser rewrite.
 */
export function readD08WebBinding(
  artifactProfile: string | undefined,
  env: WebProfileEnv,
): D08WebBinding | null {
  const raw = env.OFFSCREEN_D08_WEB_FIXTURE;
  if (raw === undefined || raw === '') return null;
  if (Buffer.byteLength(raw, 'utf8') > MAX_FLAG_BYTES) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    return null;
  const record = parsed as Record<string, unknown>;
  if (record.version !== 1 || typeof record.slotId !== 'string') return null;
  const slotId = record.slotId;
  if (!SLOT_PATTERN.test(slotId)) return null;
  // Exact canonical form: field order, no extra/duplicate field, no alternate encoding.
  if (JSON.stringify({ version: 1, slotId }) !== raw) return null;

  if (artifactProfile !== 'dev-slot') return null;
  if (env.OFFSCREEN_DEV_SLOT !== slotId) return null;
  const binding = resolveRuntimeBinding(artifactProfile, env);
  if (!binding.ok || binding.profile !== 'dev-slot' || !binding.browserRewrite)
    return null;
  return { slotId, origin: binding.origin };
}

/** Exact effective method and target (path plus any visible query); a visible `?` or `#` never matches. */
export function matchesD08Api(
  method: string,
  effectiveTarget: string,
): boolean {
  if (!Object.prototype.hasOwnProperty.call(D08_API_ROUTES, effectiveTarget))
    return false;
  return D08_API_ROUTES[effectiveTarget] === method;
}
