import { resolveRuntimeBinding, type WebBinding, type WebProfileInvalidCode } from './web-profile';

/** Typed refusal when the host profile cannot bind an API origin. Code only; no target echo. */
export class ApiOriginUnavailableError extends Error {
  readonly code: WebProfileInvalidCode;
  constructor(code: WebProfileInvalidCode) {
    super(`API origin unavailable: ${code}`);
    this.name = 'ApiOriginUnavailableError';
    this.code = code;
  }
}

function binding(): WebBinding {
  // Compiled nonsecret marker set by next.config `env`; runtime profile must match it.
  const result = resolveRuntimeBinding(process.env.OFFSCREEN_WEB_ARTIFACT_PROFILE, process.env);
  if (!result.ok) throw new ApiOriginUnavailableError(result.code);
  return result;
}

/** Trusted Nest origin for Next SSR reads. Throws ApiOriginUnavailableError if unbound. */
export function apiInternalOrigin(): string {
  return binding().origin;
}

/** True only when the origin equals the validated binding; never throws. */
export function releasePodAllowsSsr(origin: string): boolean {
  try {
    return origin === binding().origin;
  } catch {
    return false;
  }
}

/** Nest origin for the local/dev `/api` rewrite; throws for release-edge (zero rewrites). */
export function apiProxyOrigin(): string {
  const b = binding();
  if (!b.browserRewrite) throw new ApiOriginUnavailableError('profile_phase_mismatch');
  return b.origin;
}
