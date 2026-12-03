import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Database } from '@offscreen/db';
import type { Auth } from './modules/auth/auth.js';
import {
  apiRuntimeLogger,
  classifyRuntimeError,
} from './runtime-logging.js';
import { buildAppModule } from './app.module.js';
import { configureHttp } from './bootstrap/configure-http.js';

export type CreateAppOptions = Readonly<Record<string, never>>;

function reportCleanupFailure(event: 'api.runtime.cleanup_failed', error: unknown) {
  apiRuntimeLogger.emit(event, {
    errorKind: classifyRuntimeError(error),
  });
}

export async function createApp(
  database: Database,
  auth: Auth,
  origin: string,
  _options: CreateAppOptions = {},
) {
  let app: NestExpressApplication | undefined;
  try {
    const nestOptions = {
      logger: ['error', 'warn', 'log'] as ('error' | 'warn' | 'log')[],
      bodyParser: false,
      abortOnError: false,
    };
    app = await NestFactory.create<NestExpressApplication>(
      buildAppModule({
        database,
        auth,
      }),
      nestOptions,
    );
    configureHttp(app, {
      origin,
      auth,
    });
    return app;
  } catch (error) {
    if (app) {
      try {
        await app.close();
      } catch (closeError) {
        reportCleanupFailure('api.runtime.cleanup_failed', closeError);
      }
    }
    throw error;
  }
}