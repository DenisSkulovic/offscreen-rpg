/* global process, fetch */
// Mirrors apps/api createApp + configureHttp. Loaded only AFTER telemetry starts, like start-api.ts.
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import {
  Controller,
  Get,
  Put,
  Sse,
  Req,
  Res,
  Catch,
  Module,
} from '@nestjs/common';
import { BaseExceptionFilter, NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import express from 'express';
import helmet from 'helmet';
import { pino } from 'pino';
import { pinoHttp } from 'pino-http';
import { Observable } from 'rxjs';

export const stdout = [];

// copy of createLogger, writing to an array instead of stdout
const logger = pino(
  {
    level: 'info',
    base: { service: 'game-api' },
    formatters: { level: (label) => ({ level: label }) },
    timestamp: pino.stdTimeFunctions.isoTime,
  },
  { write: (line) => stdout.push(JSON.parse(line)) },
);

// copy of bootstrap/request-logging.ts (field shaping)
const fields = (req, res, value) => ({
  requestId: req.id,
  responseTime: value.responseTime,
  method: req.method,
  status: res.statusCode,
});
const requestLogging = pinoHttp({
  logger,
  genReqId: () => randomUUID(),
  serializers: {
    req: () => undefined,
    res: () => undefined,
    err: () => undefined,
  },
  customLogLevel: (_q, res) => (res.statusCode >= 500 ? 'error' : 'info'),
  customSuccessMessage: () => 'request completed',
  customErrorMessage: () => 'request failed',
  customSuccessObject: fields,
  customErrorObject: (q, r, _e, v) => fields(q, r, v),
});

// decorators applied by hand: plain JS fixture
const route = (cls, name, decorator, ...params) => {
  decorator(
    cls.prototype,
    name,
    Object.getOwnPropertyDescriptor(cls.prototype, name),
  );
  params.forEach((p, i) => p(cls.prototype, name, i));
};

class Health {
  live() {
    return { ok: true };
  }
}
route(Health, 'live', Get('live'));
Controller('healthz')(Health);

class Stories {
  home() {
    return { ok: true };
  }
  slow() {
    return new Promise(() => {});
  }
  boom() {
    throw new Error('SENTINEL-EXCEPTION-nest');
  }
  async outbound(q, res) {
    const port = Number(process.env.SINK_PORT);
    await new Promise((done) =>
      http
        .get(
          {
            host: '127.0.0.1',
            port,
            path: '/downstream/SENTINEL-OUTPATH?X-Amz-Signature=SENTINEL-AMZ',
          },
          (r) => {
            r.resume();
            r.on('end', done);
          },
        )
        .on('error', done),
    );
    await fetch(`http://127.0.0.1:${port}/via-fetch`)
      .then((r) => r.text())
      .catch(() => {});
    res.json({ ok: true });
  }
  events() {
    return new Observable((s) => {
      s.next({ data: 'x' });
    });
  }
  publication() {
    return { ok: true };
  }
  decide() {
    return { ok: true };
  }
  read() {
    return { ok: true };
  }
}
route(Stories, 'home', Get('home'));
route(Stories, 'slow', Get(':storyId/slow'));
route(Stories, 'boom', Get(':storyId/boom'));
route(Stories, 'outbound', Get(':storyId/outbound'), Req(), Res());
route(Stories, 'events', Sse(':storyId/events'));
route(Stories, 'publication', Get(':storyId/publications/:sequence'));
route(Stories, 'decide', Put(':storyId/decisions/:operationId'));
route(Stories, 'read', Get(':storyId'));
Controller('stories')(Stories);

class AppModule {}
Module({ controllers: [Health, Stories] })(AppModule);

class Problem extends BaseExceptionFilter {
  catch(exception, host) {
    const res = host.switchToHttp().getResponse();
    const status = exception?.getStatus?.() ?? exception?.status ?? 500;
    if (status >= 500)
      logger.error({ code: 'internal_error', status }, 'request exception');
    if (res.headersSent) return res.end();
    res
      .status(status)
      .type('application/problem+json')
      .send(JSON.stringify({ status }));
  }
}
Catch()(Problem);

export async function createApp(httpsOptions) {
  const server = express();
  server.enable('strict routing');
  server.enable('case sensitive routing');
  server.use(requestLogging);
  const app = await NestFactory.create(AppModule, new ExpressAdapter(server), {
    logger: false,
    bodyParser: false,
    abortOnError: false,
    ...(httpsOptions && { httpsOptions }),
  });
  const ex = app.getHttpAdapter().getInstance();
  ex.use(helmet());
  ex.use('/api', (req, res, next) => {
    if (req.method === 'HEAD') return res.status(404).end();
    if (
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
      !req.path.startsWith('/auth/') &&
      req.headers.origin !== 'https://app.test'
    )
      return res.status(403).json({ code: 'invalid_origin' });
    next();
  });
  // mountAuthRoutes shape
  ex.post(
    '/api/auth/sign-in/social',
    express.json({ limit: '64kb' }),
    (_q, _r, next) =>
      Promise.reject(new Error('SENTINEL-EXCEPTION-express')).catch(next),
  );
  // mountLaunchBodyParser shape
  ex.post(
    '/api/stories/launch-quotes',
    (req, _r, next) =>
      next(
        req.headers.cookie
          ? undefined
          : Object.assign(new Error('SENTINEL-EXCEPTION-cookie'), {
              status: 401,
            }),
      ),
    express.json({ limit: '256kb' }),
  );
  app.useBodyParser('json', { limit: '64kb' });
  app.useGlobalFilters(new Problem(app.getHttpAdapter()));
  app.setGlobalPrefix('api', { exclude: ['healthz/live', 'healthz/ready'] });
  await app.listen(0, '127.0.0.1');
  return app;
}
