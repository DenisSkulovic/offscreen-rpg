// The API with every module it can ever register, for reading its routes. Nest's preview mode
// builds no controller and no provider, so none of the parts below is ever used.
import type { NestApplicationOptions } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { OpenAPIObject } from '@nestjs/swagger';
import {
  buildAppModule,
  type BuildAppModuleInput,
} from '../../src/app.module.js';
import { createLocalInspection } from '../../src/host/local-inspection.module.js';
import { ROUTE_PREFIX } from '../../src/http/request-pipeline.module.js';
import { OpenApiDocumentClient } from '../../src/openapi/openapi-document.client.js';
import { stub } from './stub.js';

type Story = NonNullable<BuildAppModuleInput['story']>;

/** Typed as a Pick: Nest's own option type is a class. */
const PREVIEW: Pick<
  NestApplicationOptions,
  'preview' | 'logger' | 'abortOnError'
> = { preview: true, logger: false, abortOnError: false };

export async function describeEveryRoute(): Promise<OpenAPIObject> {
  const app = await NestFactory.create<NestExpressApplication>(
    buildAppModule({
      database: stub<BuildAppModuleInput['database']>({}),
      sessions: stub<BuildAppModuleInput['sessions']>({}),
      story: { dev: stub<NonNullable<Story['dev']>>({}) },
      admin: stub<NonNullable<BuildAppModuleInput['admin']>>({
        operations: stub<
          NonNullable<BuildAppModuleInput['admin']>['operations']
        >({}),
      }),
      billing: stub<NonNullable<BuildAppModuleInput['billing']>>({}),
      localInspection: createLocalInspection(),
    }),
    PREVIEW,
  );
  app.setGlobalPrefix(...ROUTE_PREFIX);
  return new OpenApiDocumentClient().describe(app);
}
