/**
 * Pure native-host profile parser and API binding resolver.
 * No `server-only` marker: `next.config.ts` imports it. Never import from client code.
 * Origins derive only from the validated profile; no header, hostname, regex or URL fallback.
 */

export const WEB_PROFILES = ['local-compat', 'dev-slot', 'release-edge'] as const;
export type WebProfile = (typeof WEB_PROFILES)[number];

export type WebProfileInvalidCode =
  | 'profile_missing'
  | 'profile_unknown'
  | 'profile_phase_mismatch'
  | 'profile_runtime_mismatch'
  | 'slot_invalid'
  | 'namespace_missing'
  | 'namespace_invalid'
  | 'namespace_foreign';

/** Sanitized refusal: a code only, never an env value or target. */
export type WebProfileInvalid = { readonly ok: false; readonly code: WebProfileInvalidCode };

export type WebProfileEnv = Readonly<Record<string, string | undefined>>;

export type WebBinding = {
  readonly ok: true;
  readonly profile: WebProfile;
  /** Trusted Nest origin for SSR reads and local/dev browser rewrites. */
  readonly origin: string;
  /** True for local-compat and dev-slot; release-edge has zero external rewrites. */
  readonly browserRewrite: boolean;
};

/** Next phase constant values (string literals so config can import this without next). */
export const PHASE_DEVELOPMENT_SERVER = 'phase-development-server';
export const PHASE_PRODUCTION_BUILD = 'phase-production-build';
export const PHASE_PRODUCTION_SERVER = 'phase-production-server';

export const LOCAL_API_ORIGIN = 'http://127.0.0.1:3001';
const API_PORT = 3001;
const DEV_SLOT_PATTERN = /^dev-([1-9][0-9]*)$/;
const DNS_LABEL_PATTERN = /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/;
const DEV_NAMESPACE_PREFIX = /^offscreen-dev(-|$)/;

function invalid(code: WebProfileInvalidCode): WebProfileInvalid {
  return { ok: false, code };
}

export function isWebProfile(value: unknown): value is WebProfile {
  return typeof value === 'string' && (WEB_PROFILES as readonly string[]).includes(value);
}

/**
 * Build/config-time selection. `OFFSCREEN_WEB_PROFILE` is explicit for every phase.
 * local-compat: any phase; dev-slot: next dev only; release-edge: production build/server only.
 * Never requires a release namespace (release build has none).
 */
export function parseBuildProfile(
  phase: string,
  env: WebProfileEnv,
): { readonly ok: true; readonly profile: WebProfile } | WebProfileInvalid {
  const raw = env.OFFSCREEN_WEB_PROFILE;
  if (raw === undefined || raw === '') return invalid('profile_missing');
  if (!isWebProfile(raw)) return invalid('profile_unknown');
  const allowed =
    raw === 'local-compat'
      ? phase === PHASE_DEVELOPMENT_SERVER ||
        phase === PHASE_PRODUCTION_BUILD ||
        phase === PHASE_PRODUCTION_SERVER
      : raw === 'dev-slot'
        ? phase === PHASE_DEVELOPMENT_SERVER
        : phase === PHASE_PRODUCTION_BUILD || phase === PHASE_PRODUCTION_SERVER;
  if (!allowed) return invalid('profile_phase_mismatch');
  return { ok: true, profile: raw };
}

function serviceOrigin(namespace: string): string {
  return `http://game-api.${namespace}.svc.cluster.local:${API_PORT}`;
}

/**
 * Runtime binding. `artifactProfile` is the compiled nonsecret marker
 * (`OFFSCREEN_WEB_ARTIFACT_PROFILE`); the runtime `OFFSCREEN_WEB_PROFILE` must equal it.
 */
export function resolveRuntimeBinding(
  artifactProfile: string | undefined,
  env: WebProfileEnv,
): WebBinding | WebProfileInvalid {
  if (!isWebProfile(artifactProfile)) return invalid('profile_unknown');
  const runtime = env.OFFSCREEN_WEB_PROFILE;
  if (runtime === undefined || runtime === '') return invalid('profile_missing');
  if (!isWebProfile(runtime)) return invalid('profile_unknown');
  if (runtime !== artifactProfile) return invalid('profile_runtime_mismatch');

  if (artifactProfile === 'local-compat') {
    return { ok: true, profile: 'local-compat', origin: LOCAL_API_ORIGIN, browserRewrite: true };
  }

  const supplied = env.OFFSCREEN_WEB_API_NAMESPACE;

  if (artifactProfile === 'dev-slot') {
    const match = DEV_SLOT_PATTERN.exec(env.OFFSCREEN_DEV_SLOT ?? '');
    if (!match) return invalid('slot_invalid');
    const derived = `offscreen-dev-${match[1]}`;
    if (supplied === undefined || supplied === '') return invalid('namespace_missing');
    if (supplied !== derived) return invalid('namespace_foreign');
    return { ok: true, profile: 'dev-slot', origin: serviceOrigin(derived), browserRewrite: true };
  }

  // release-edge
  if (supplied === undefined || supplied === '') return invalid('namespace_missing');
  if (!DNS_LABEL_PATTERN.test(supplied)) return invalid('namespace_invalid');
  if (DEV_NAMESPACE_PREFIX.test(supplied)) return invalid('namespace_foreign');
  return { ok: true, profile: 'release-edge', origin: serviceOrigin(supplied), browserRewrite: false };
}
