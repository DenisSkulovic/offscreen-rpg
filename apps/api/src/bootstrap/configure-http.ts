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
  app.useBodyParser('json', { limit: '64kb' });
  app.useGlobalFilters(
    new ProblemDetailsFilter(app.getHttpAdapter(), input.logger),
  );
  app.setGlobalPrefix('api', { exclude: ['healthz/live', 'healthz/ready'] });
}
