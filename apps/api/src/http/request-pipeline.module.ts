import type { NestExpressApplication } from '@nestjs/platform-express';
import express, { type Application } from 'express';
import helmet from 'helmet';
import type { Auth } from '@offscreen/authn';
import type { Logger } from '@offscreen/observability';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AuthOperations } from '../modules/auth/auth-operations.state.js';
import { mountAuthRoutes } from '../modules/auth/auth-routes.module.js';
import { JsonBodyMiddleware } from './json-body.middleware.js';
import { AuthRateLimitMiddleware } from './limits/auth-rate-limit.middleware.js';
import { BILLING_WEBHOOK_PATH, OriginMiddleware } from './origin.middleware.js';
import { ProblemClient } from './problems/problem.client.js';
import { ProblemDetailsFilter } from './problems/problem-details.filter.js';
import { SessionCookieMiddleware } from './session-cookie.middleware.js';

export type ConfigureHttpInput = Readonly<{
  origin: string;
  auth: Auth;
  logger?: Logger | undefined;
}>;

/** Every route is under `/api`, except the probes (API-54, API-55). */
export const ROUTE_PREFIX: Parameters<
  NestExpressApplication['setGlobalPrefix']
> = ['api', { exclude: ['healthz/live', 'healthz/ready'] }];

/** The JSON parsers of every route the auth mount and the raw webhook do not serve. */
function mountJsonParsers(
  app: NestExpressApplication,
  problems: ProblemClient,
  jsonBody: JsonBodyMiddleware,
): void {
  const server: Application = app.getHttpAdapter().getInstance();
  const sessionCookie = new SessionCookieMiddleware(problems);
  // The longest Story Prompt and storyteller prompt fit only where one is taken (API-115).
  // One registration each: telemetry names a route by the single path Express matched (API-50).
  for (const path of ['/api/stories', '/api/stories/:storyId/prompt']) {
    server.post(
      path,
      sessionCookie.use.bind(sessionCookie),
      express.json({ limit: '256kb', inflate: false }),
    );
  }
  server.use('/api', jsonBody.use.bind(jsonBody));
  app.useBodyParser('json', { limit: '64kb', inflate: false });
}

export function configureHttp(
  app: NestExpressApplication,
  input: ConfigureHttpInput,
): void {
  const server: Application = app.getHttpAdapter().getInstance();
  const problems = new ProblemClient(input.logger);
  server.use(helmet());
  const origin = new OriginMiddleware(input.origin, problems);
  server.use('/api', origin.use.bind(origin));
  // Stripe signs the exact bytes, so the webhook body is read raw, before any JSON parser.
  server.use(
    `/api${BILLING_WEBHOOK_PATH}`,
    express.raw({ type: 'application/json', limit: '256kb', inflate: false }),
  );
  const authLimit = new AuthRateLimitMiddleware(
    app.get(ThrottlerStorage),
    problems,
  );
  const jsonBody = new JsonBodyMiddleware(problems);
  mountAuthRoutes(server, {
    auth: input.auth,
    operations: app.get(AuthOperations),
    limit: authLimit.use.bind(authLimit),
    admit: jsonBody.admit.bind(jsonBody),
    problems,
  });
  mountJsonParsers(app, problems, jsonBody);
  app.useGlobalFilters(
    new ProblemDetailsFilter(app.getHttpAdapter(), problems),
  );
  app.setGlobalPrefix(...ROUTE_PREFIX);
}
