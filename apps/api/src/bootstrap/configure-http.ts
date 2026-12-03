import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import { toNodeHandler } from 'better-auth/node';
import type { Auth } from '../modules/auth/auth.js';

export type ConfigureHttpInput = Readonly<{
  origin: string;
  auth: Auth;
}>;

export function configureHttp(
  app: NestExpressApplication,
  input: ConfigureHttpInput,
): void {
  const express = app.getHttpAdapter().getInstance();
  express.use(helmet());
  express.use(
    '/api',
    (request: Request, response: Response, next: NextFunction) => {
      request.headers['x-offscreen-client-ip'] =
        request.socket.remoteAddress ?? '127.0.0.1';
      response.setHeader('Cache-Control', 'no-store');
      if (
        ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method) &&
        !request.path.startsWith('/auth/') &&
        request.headers.origin !== input.origin
      ) {
        response.status(403).json({ code: 'invalid_origin' });
        return;
      }
      next();
    },
  );
  express.all('/api/auth/{*path}', toNodeHandler(input.auth));
  app.useBodyParser('json', { limit: '64kb' });
  app.setGlobalPrefix('api', { exclude: ['healthz/live', 'healthz/ready'] });
}
