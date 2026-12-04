import { NestFactory } from '@nestjs/core';
import {
  ExpressAdapter,
  type NestExpressApplication,
} from '@nestjs/platform-express';
import express from 'express';
import type { Logger } from '@offscreen/observability';
import type { Database } from '@offscreen/db';
import type { Auth } from '@offscreen/authn';
import { buildAppModule } from './app.module.js';
import { configureHttp } from './bootstrap/configure-http.js';
import { NestLogger } from './bootstrap/nest-logger.js';
import { requestLogging } from './bootstrap/request-logging.js';

export type CreateAppOptions = Readonly<{
  /** Process logger; absent in tests that need no logging. */
  logger?: Logger;
  /** Runs once after the database closes during native shutdown (telemetry flush). */
  onShutdown?: () => Promise<void>;
}>;

export async function createApp(
  database: Database,
  auth: Auth,
  origin: string,
  options: CreateAppOptions = {},
) {
  let app: NestExpressApplication | undefined;
  try {
    const server = express();
    // Exact route matching: no trailing-slash or letter-case alias of an admitted operation.
    // Set before the router exists (the router reads these once).
    server.enable('strict routing');
    server.enable('case sensitive routing');
    if (options.logger) server.use(requestLogging(options.logger));
    app = await NestFactory.create<NestExpressApplication>(
      buildAppModule({ database, auth, onShutdown: options.onShutdown }),
      new ExpressAdapter(server),
      {
        logger: options.logger
          ? new NestLogger(options.logger)
          : ['error', 'warn'],
        bodyParser: false,
        abortOnError: false,
      },
    );
    configureHttp(app, {
      origin,
      auth,
    });
    return app;
  } catch (error) {
    if (app) {
      await app.close().catch(() => undefined);
    }
    throw error;
  }
}
