import type { INestApplication } from '@nestjs/common';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
} from '@nestjs/swagger';
import { AUTH_PATHS } from './auth-routes.schema.js';
import { completeDocument } from './openapi-document.mapper.js';

/** The areas of the API, in the order a reader should meet them. */
const AREAS = {
  'Sign-in': 'The session: GitHub sign-in, sign-out and who is signed in.',
  'Story catalogue': 'What a new story can be started from.',
  Stories: 'Starting, continuing and reading a story.',
  'Story library': 'The documents of a story as they stood at a passage.',
  Collections: 'Reference documents a story can use.',
  Billing: 'The membership, paid through Stripe.',
  Health: 'The container probes, outside `/api`.',
  'Local staff': 'Operator routes. Only in the local staff entry point.',
  'Local inspection': 'Developer routes. Only in `development-poc`.',
} as const;

const INTRODUCTION = `
Every route needs a session unless it says otherwise. To try the routes, sign in to the Web
application in this browser, then open this page under the same origin.

**Owner tag.** Routes that touch a user's data also need the tag of the current session, so that a
page left open by another user changes nothing. Read \`ownerTag\` from \`GET /api/me\` and enter it
under **Authorize**.

**Refusals.** Every error is Problem Details with a stable \`code\`. Each route lists its codes.

**Commands.** \`202\` means the work was admitted, not finished: read the story to see it. Money
travels as a string of micro-dollars.
`.trim();

/** Generates the OpenAPI document of an application and serves the page over it (API-80, API-82). */
export class OpenApiDocumentClient {
  /** Every route the application registered, and the authentication operations. */
  describe(app: INestApplication): OpenAPIObject {
    const generated = SwaggerModule.createDocument(app, this.introduction(), {
      autoTagControllers: false,
    });
    return completeDocument({
      ...generated,
      paths: { ...AUTH_PATHS, ...generated.paths },
    });
  }

  /** `GET /api/docs` and `GET /api/docs/json`; called before the application listens. */
  serve(app: INestApplication): void {
    SwaggerModule.setup('api/docs', app, () => this.describe(app), {
      jsonDocumentUrl: 'api/docs/json',
      raw: ['json'],
      customSiteTitle: 'Storyhand API',
      swaggerOptions: {
        persistAuthorization: true,
        docExpansion: 'list',
        displayRequestDuration: true,
      },
    });
  }

  private introduction(): Omit<OpenAPIObject, 'paths'> {
    const builder = new DocumentBuilder()
      .setTitle('Storyhand API')
      .setDescription(INTRODUCTION)
      .addApiKey(
        {
          type: 'apiKey',
          in: 'cookie',
          name: 'better-auth.session_token',
          description: 'Set by signing in; the browser sends it by itself.',
        },
        'session',
      )
      .addApiKey(
        {
          type: 'apiKey',
          in: 'header',
          name: 'X-Offscreen-Owner',
          description: '`ownerTag` of `GET /api/me`.',
        },
        'ownerTag',
      )
      .addApiKey(
        {
          type: 'apiKey',
          in: 'query',
          name: 'owner',
          description: 'The same tag, for a stream or an image.',
        },
        'ownerTagInQuery',
      );
    for (const [name, description] of Object.entries(AREAS)) {
      builder.addTag(name, description);
    }
    return builder.build();
  }
}
