import { authEnvSchema } from './auth-config.schema.js';

export interface AuthConfig {
  readonly origin: string;
  readonly secret: string;
  readonly githubClientId: string;
  readonly githubClientSecret: string;
  readonly cookiePrefix?: string;
}

/** Throws an error that names every invalid setting and none of their values (AN-4, AN-64). */
export function readAuthConfig(
  env: Readonly<Record<string, string | undefined>>,
): AuthConfig {
  const result = authEnvSchema.safeParse(env);
  if (!result.success) {
    const settings = result.error.issues.map((issue) => issue.path.join('.'));
    throw new Error(
      `Invalid authentication configuration: ${settings.join(', ')}`,
    );
  }
  const { BETTER_AUTH_COOKIE_PREFIX: cookiePrefix, ...settings } = result.data;
  return {
    origin: settings.APP_ORIGIN,
    secret: settings.BETTER_AUTH_SECRET,
    githubClientId: settings.GITHUB_CLIENT_ID,
    githubClientSecret: settings.GITHUB_CLIENT_SECRET,
    ...(cookiePrefix === undefined ? {} : { cookiePrefix }),
  };
}
