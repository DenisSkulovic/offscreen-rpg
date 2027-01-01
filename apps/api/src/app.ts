import { NestFactory } from '@nestjs/core';
import type { NestApplicationOptions } from '@nestjs/common';
import {
  ExpressAdapter,
  type NestExpressApplication,
} from '@nestjs/platform-express';
import express from 'express';
import type { HostTlsOptions } from './config/host-tls.client.js';
import type { Logger } from '@offscreen/observability';
import {
  createBillingEventDispatcher,
  createBillingServices,
  createStripeClient,
  type BillingConfig,
} from '@offscreen/billing';
import type { Database } from '@offscreen/db';
import type { AuthnServices } from '@offscreen/authn';
import { buildAppModule } from './app.module.js';
import type { StoryRuntimeDependencies } from './modules/story-play/story-play.providers.js';
import type { BuildAppModuleInput } from './app.module.js';
import { configureHttp } from './http/request-pipeline.module.js';
import { NestLogger } from './observation/nest-log.client.js';
import { requestLogging } from './observation/request-log.middleware.js';
import { RequestMetricsMiddleware } from './observation/request-metrics.middleware.js';
import { ConnectionDrain } from './host/connection-drain.state.js';
import { assignRequestId } from './http/request-id.middleware.js';

/**
 * Policy (API-64): a client gets 10 s to send its headers and 30 s for the whole request; an
 * idle keep-alive connection stays open 65 s, longer than the Gateway's idle timeout, so the
 * Gateway never reuses a connection the API is closing. A stream's response is not bounded.
 */
export const SERVER_TIMEOUTS = {
  headersTimeout: 10_000,
  requestTimeout: 30_000,
  keepAliveTimeout: 65_000,
} as const;

export type CreateAppOptions = Readonly<{
  /** Process logger; absent in tests that need no logging. */
  logger?: Logger;
  /** Native Nest HTTPS options for the checkout-local development host; absent means plain HTTP. */
  httpsOptions?: HostTlsOptions | undefined;
  /** The story routes; absent means they are not registered. */
  story?: StoryRuntimeDependencies | undefined;
  collectionOperations?: BuildAppModuleInput['collectionOperations'];
  /** The local staff routes; the app closes `admin` when it shuts down. */
  admin?: BuildAppModuleInput['admin'];
  /** The local inspection routes; absent means they are not registered. */
  localInspection?: BuildAppModuleInput['localInspection'];
  /** Proxies in front of the API whose `X-Forwarded-For` entry is trusted; 0 trusts none. */
  trustedProxyHops?: number;
  /** The billing settings; absent means the billing routes are not registered (API-75). */
  billing?: (BillingConfig & { brokerUrl: string }) | undefined;
  /** Shares the rate-limit counts with the other API processes; absent counts in this process. */
  redis?: BuildAppModuleInput['redis'];
}>;

/** Nest's application options. Typed as a Pick because Nest's own option type is a class, which an object literal cannot be assigned to. */
function nestOptions(
  options: CreateAppOptions,
): Pick<
  NestApplicationOptions,
  'logger' | 'bodyParser' | 'abortOnError' | 'httpsOptions'
> {
  return {
    logger: options.logger ? new NestLogger(options.logger) : ['error', 'warn'],
    bodyParser: false,
    abortOnError: false,
    ...(options.httpsOptions && { httpsOptions: options.httpsOptions }),
  };
}

/** The billing runtime where billing is configured; its dispatcher connects in the background. */
function openBilling(
  database: Database,
  origin: string,
  { billing, logger }: CreateAppOptions,
): BuildAppModuleInput['billing'] {
  return (
    billing && {
      services: createBillingServices({
        db: database.db,
        stripe: createStripeClient(billing),
        config: billing,
        logger,
      }),
      dispatcher: createBillingEventDispatcher({
        url: billing.brokerUrl,
        logger,
      }),
      returnUrl: `${origin}/account/billing`,
    }
  );
}

export async function createApp(
  database: Database,
  authn: Pick<AuthnServices, 'auth' | 'closures' | 'sessions'>,
  origin: string,
  options: CreateAppOptions = {},
) {
  let app: NestExpressApplication | undefined;
  let billing: BuildAppModuleInput['billing'];
  try {
    const server = express();
    // Exact route matching: no trailing-slash or letter-case alias of an admitted operation.
    // Set before the router exists (the router reads these once).
    server.enable('strict routing');
    server.enable('case sensitive routing');
    server.set('trust proxy', options.trustedProxyHops ?? 0);
    server.use(assignRequestId);
    const requestMetrics = new RequestMetricsMiddleware();
    server.use(requestMetrics.use.bind(requestMetrics));
    if (options.logger) {
      server.use(requestLogging(options.logger));
    }
    billing = openBilling(database, origin, options);
    app = await NestFactory.create<NestExpressApplication>(
      buildAppModule({
        database,
        sessions: authn.sessions,
        closures: authn.closures,
        logger: options.logger,
        story: options.story,
        collectionOperations: options.collectionOperations,
        localInspection: options.localInspection,
        admin: options.admin,
        redis: options.redis,
        billing,
      }),
      new ExpressAdapter(server),
      nestOptions(options),
    );
    Object.assign(app.getHttpServer(), SERVER_TIMEOUTS);
    new ConnectionDrain(app.getHttpServer()).watch();
    configureHttp(app, {
      origin,
      auth: authn.auth,
      logger: options.logger,
    });
    return app;
  } catch (error) {
    if (app) {
      await app.close().catch(() => undefined);
    }
    // Also where the application never existed: its reconnects would keep the process alive.
    await billing?.dispatcher.close();
    throw error;
  }
}
