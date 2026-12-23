import { authEnvSchema } from './auth-config.schema.js';

export function readAuthConfig(env: Record<string, string | undefined>) {
  const result = authEnvSchema.safeParse(env);
  if (!result.success) {
    throw new Error(
      `Invalid authentication configuration: ${result.error.issues.map((issue) => issue.path.join('.')).join(', ')}`,
    );
  }
  return {
    origin: result.data.APP_ORIGIN,
    secret: result.data.BETTER_AUTH_SECRET,
    githubClientId: result.data.GITHUB_CLIENT_ID,
    githubClientSecret: result.data.GITHUB_CLIENT_SECRET,
    ...(result.data.BETTER_AUTH_COOKIE_PREFIX
      ? { cookiePrefix: result.data.BETTER_AUTH_COOKIE_PREFIX }
      : {}),
  };
}

export type AuthConfig = ReturnType<typeof readAuthConfig>;
