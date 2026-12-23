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

/** The JSON parsers of every route the auth mount and the raw webhook do not serve. */
function mountJsonParsers(
  app: NestExpressApplication,
  problems: ProblemClient,
): void {
  const server: Application = app.getHttpAdapter().getInstance();
  const sessionCookie = new SessionCookieMiddleware(problems);
  // The longest Story Prompt and storyteller prompt fit on the story start only.
  server.post(
    '/api/stories',
    sessionCookie.use.bind(sessionCookie),
    express.json({ limit: '256kb', inflate: false }),
  );
  const jsonBody = new JsonBodyMiddleware(problems);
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
    express.raw({ type: 'application/json', limit: '256kb' }),
  );
  const authLimit = new AuthRateLimitMiddleware(
    app.get(ThrottlerStorage),
    problems,
  );
  mountAuthRoutes(server, {
    auth: input.auth,
    operations: app.get(AuthOperations),
    limit: authLimit.use.bind(authLimit),
    problems,
  });
  mountJsonParsers(app, problems);
  app.useGlobalFilters(
    new ProblemDetailsFilter(app.getHttpAdapter(), problems),
  );
  app.setGlobalPrefix('api', { exclude: ['healthz/live', 'healthz/ready'] });
}
