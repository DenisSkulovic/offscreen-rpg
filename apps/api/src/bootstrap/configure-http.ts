import type { NestExpressApplication } from '@nestjs/platform-express';
import express, {
  type Application,
  type Request,
  type Response,
  type NextFunction,
} from 'express';
import helmet from 'helmet';
import type { Auth } from '@offscreen/authn';
import type { Logger } from '@offscreen/observability';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AuthOperations } from '../modules/auth/auth-operations.js';
import { mountAuthRoutes } from '../modules/auth/auth-http.js';
import {
  ProblemDetailsFilter,
  sendProblem,
} from '../http/problem-details.filter.js';
import { limitAuthRoute } from '../http/rate-limit.js';
import { RefusalError } from '../http/refusal-codes.js';

export type ConfigureHttpInput = Readonly<{
  origin: string;
  auth: Auth;
  logger?: Logger | undefined;
}>;

const BILLING_WEBHOOK_PATH = '/billing/webhook';

/** API-13: a larger body is read only for a caller that presents a session cookie. */
function requireSessionCookie(logger: Logger | undefined) {
  return (request: Request, response: Response, next: NextFunction) => {
    if (request.headers.cookie?.includes('session_token=')) {
      next();
      return;
    }
    sendProblem(new RefusalError('unauthenticated'), request, response, logger);
  };
}

/**
 * API-12: a JSON route takes an `application/json` body or none; the parsers refuse an encoded one.
 * `Content-Length: 0` is what a browser sends for no body.
 */
function requireJsonBody(logger: Logger | undefined) {
  return (request: Request, response: Response, next: NextFunction) => {
    const sent =
      request.headers['transfer-encoding'] !== undefined ||
      Number(request.headers['content-length'] ?? 0) > 0;
    if (!sent || request.is('application/json') === 'application/json') {
      next();
      return;
    }
    sendProblem(
      new RefusalError('unsupported_media_type'),
      request,
      response,
      logger,
    );
  };
}

/** The JSON parsers of every route the auth mount and the raw webhook do not serve. */
function mountJsonParsers(
  app: NestExpressApplication,
  logger: Logger | undefined,
): void {
  const server: Application = app.getHttpAdapter().getInstance();
  // The longest Story Prompt and storyteller prompt fit on the story start only.
  server.post(
    '/api/stories',
    requireSessionCookie(logger),
    express.json({ limit: '256kb', inflate: false }),
  );
  const jsonBody = requireJsonBody(logger);
  server.use(
    '/api',
    (request: Request, response: Response, next: NextFunction) => {
      // The auth routes and the raw webhook keep their own parsers.
      if (
        request.path.startsWith('/auth/') ||
        request.path === BILLING_WEBHOOK_PATH
      ) {
        next();
        return;
      }
      jsonBody(request, response, next);
    },
  );
  app.useBodyParser('json', { limit: '64kb', inflate: false });
}

export function configureHttp(
  app: NestExpressApplication,
  input: ConfigureHttpInput,
): void {
  const server: Application = app.getHttpAdapter().getInstance();
  server.use(helmet());
  server.use(
    '/api',
    (request: Request, response: Response, next: NextFunction) => {
      // Express answers HEAD from GET routes; no operation is admitted for it.
      if (request.method === 'HEAD') {
        response.status(404).end();
        return;
      }
      // The address through the trusted proxy hops only (`trust proxy`).
      request.headers['x-offscreen-client-ip'] = request.ip ?? '127.0.0.1';
      response.setHeader('Cache-Control', 'no-store');
      if (
        ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method) &&
        !request.path.startsWith('/auth/') &&
        // Stripe sends no Origin; its signature authenticates the webhook (API-77).
        request.path !== BILLING_WEBHOOK_PATH &&
        request.headers.origin !== input.origin
      ) {
        sendProblem(
          new RefusalError('invalid_origin'),
          request,
          response,
          input.logger,
        );
        return;
      }
      next();
    },
  );
  // Stripe signs the exact bytes, so the webhook body is read raw, before any JSON parser.
  server.use(
    `/api${BILLING_WEBHOOK_PATH}`,
    express.raw({ type: 'application/json', limit: '256kb' }),
  );
  mountAuthRoutes(server, {
    auth: input.auth,
    operations: app.get(AuthOperations),
    limit: limitAuthRoute(app.get(ThrottlerStorage), input.logger),
    logger: input.logger,
  });
  mountJsonParsers(app, input.logger);
  app.useGlobalFilters(
    new ProblemDetailsFilter(app.getHttpAdapter(), input.logger),
  );
  app.setGlobalPrefix('api', { exclude: ['healthz/live', 'healthz/ready'] });
}
