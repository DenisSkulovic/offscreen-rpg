import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Application, Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import type { Auth } from '@offscreen/authn';
import type { Logger } from '@offscreen/observability';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AuthOperations } from '../modules/auth/auth-operations.js';
import { mountAuthRoutes } from '../modules/auth/auth-http.js';
import { mountLaunchBodyParser } from '../http/launch-body-parser.js';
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

export function configureHttp(
  app: NestExpressApplication,
  input: ConfigureHttpInput,
): void {
  const express: Application = app.getHttpAdapter().getInstance();
  express.use(helmet());
  express.use(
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
  mountAuthRoutes(express, {
    auth: input.auth,
    operations: app.get(AuthOperations),
    limit: limitAuthRoute(app.get(ThrottlerStorage), input.logger),
    logger: input.logger,
  });
  mountLaunchBodyParser(express);
  app.useBodyParser('json', { limit: '64kb' });
  app.useGlobalFilters(
    new ProblemDetailsFilter(app.getHttpAdapter(), input.logger),
  );
  app.setGlobalPrefix('api', { exclude: ['healthz/live', 'healthz/ready'] });
}
