// W6-11 T01, workbench profile: which stack a run boots and how its environments differ.
// No relative imports: `harness.unit.mjs` loads this file with Node's type stripping.
import { readdirSync } from 'node:fs';

export type StackProfile = 'ordinary' | 'workbench';

export function readStackProfile(value: string | undefined): StackProfile {
  if (value === undefined || value === 'ordinary') {
    return 'ordinary';
  }
  if (value === 'workbench') {
    return value;
  }
  throw new Error(
    'NOT RUN: OFFSCREEN_E2E_PROFILE must be unset, ordinary or workbench',
  );
}

/** Settings the workbench stack decides itself; a case may not change them. */
const FIXED_IN_WORKBENCH =
  /^(NODE_ENV|NODE_OPTIONS|NODE_TLS_.*|SSL_CERT_.*|DEV_API_TLS_.*|DEV_INSPECTORS|PREVIEW_.*|STORY_SYNTHETIC_FUNDING.*|STORY_LIVE_AUTHORIZATION|MODELS_.*|WRITER_ROUTES|OFFSCREEN_DEPLOYMENT|OFFSCREEN_DEV_WORKBENCH|OFFSCREEN_E2E_.*|API_INTERNAL_URL|API_HOST|API_PORT|APP_ORIGIN|BETTER_AUTH_SECRET)$/;

export function checkWorkbenchOverrides(
  overrides: Record<string, string | undefined> = {},
): void {
  const refused = Object.keys(overrides).filter((name) =>
    FIXED_IN_WORKBENCH.test(name),
  );
  if (refused.length > 0) {
    throw new Error(`workbench profile refuses ${refused.join(', ')}`);
  }
}

/** `next dev` would load these on top of the explicit environment. */
export function checkNoWebEnvFiles(webDir: string): void {
  const found = readdirSync(webDir).filter(
    (name) => name.startsWith('.env') && !name.endsWith('.example'),
  );
  if (found.length > 0) {
    throw new Error(`NOT RUN: apps/web holds ${found.join(', ')}`);
  }
}

export interface ServiceEnvs {
  readonly api: Record<string, string>;
  readonly worker: Record<string, string>;
  readonly web: Record<string, string>;
}

export interface WorkbenchEnvInput {
  readonly apiOrigin: string;
  readonly inspectorIds: readonly string[];
  /** `derivedEnv(dir, 'api')` of `infra/development/host-identity.mjs`. */
  readonly apiTls: Record<string, string>;
  /** `derivedEnv(dir, 'web')` of the same module. */
  readonly webTrust: Record<string, string>;
}

/** The API serves HTTPS and names the inspectors; Web is `next dev` that trusts only that certificate. */
export function toWorkbenchEnvs(
  envs: ServiceEnvs,
  input: WorkbenchEnvInput,
): ServiceEnvs {
  const web: Record<string, string> = {
    ...envs.web,
    ...input.webTrust,
    // `--use-openssl-ca` joins the egress preload; it must not replace it.
    NODE_OPTIONS: `${input.webTrust['NODE_OPTIONS']} ${envs.web['NODE_OPTIONS']}`,
    NODE_ENV: 'development',
    API_INTERNAL_URL: input.apiOrigin,
    OFFSCREEN_DEV_WORKBENCH: '1',
    OFFSCREEN_E2E_ANSWER_NEXT_VERSION_CHECK: '1',
  };
  delete web['OFFSCREEN_E2E_HOST_ALIAS'];
  return {
    api: {
      ...envs.api,
      ...input.apiTls,
      DEV_INSPECTORS: input.inspectorIds.join(','),
    },
    worker: envs.worker,
    web,
  };
}
