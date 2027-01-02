import type { OpenAPIObject } from '@nestjs/swagger';
import type { RefusalCode } from '../http/problems/refusal.rules.js';

const PUBLIC = { tags: ['Sign-in'], security: [] };
const TEXT = { type: 'string' as const };

/** A navigation: every failure and refusal of it is a redirect. */
const REFUSES_NOTHING = { 'x-refusals': 'none' };
const REFUSES_SIGN_OUT = {
  'x-refusals': [
    'body_too_large',
    'forbidden',
    'invalid_request',
    'unavailable',
    'unsupported_media_type',
    'web_owner_required',
    'web_owner_malformed',
    'web_owner_changed',
  ] satisfies RefusalCode[],
};
const REFUSES_SIGN_IN = {
  'x-refusals': [
    'invalid_request',
    'forbidden',
    'unavailable',
  ] satisfies RefusalCode[],
};

/** Better Auth's own handler answers these three; `modules/auth/auth-routes.module.ts` mounts them. */
export const AUTH_PATHS: OpenAPIObject['paths'] = {
  '/api/auth/sign-in/social': {
    post: {
      ...PUBLIC,
      operationId: 'signIn',
      summary: 'Starts signing in with GitHub',
      description:
        'Answers the GitHub address to send the browser to. Better Auth checks the origin.',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['provider'],
              properties: {
                provider: { type: 'string', enum: ['github'] },
                callbackURL: {
                  ...TEXT,
                  description: 'Where the browser goes once signed in.',
                },
                errorCallbackURL: {
                  ...TEXT,
                  description: 'Where it goes when signing in failed.',
                },
              },
            },
          },
        },
      },
      responses: {
        200: {
          description: 'The answer.',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['url', 'redirect'],
                properties: { url: TEXT, redirect: { type: 'boolean' } },
              },
            },
          },
        },
      },
      ...REFUSES_SIGN_IN,
    },
  },
  '/api/auth/callback/github': {
    get: {
      ...PUBLIC,
      operationId: 'signInCallback',
      summary: 'Finishes signing in when GitHub sends the browser back',
      description: 'For GitHub only: sets the session cookie and redirects.',
      parameters: [
        { name: 'code', in: 'query', schema: TEXT },
        { name: 'state', in: 'query', schema: TEXT },
        { name: 'error', in: 'query', schema: TEXT },
      ],
      responses: {
        302: {
          description:
            'To `callbackURL`; a failure or a refusal to `errorCallbackURL` or the sign-in page.',
        },
      },
      ...REFUSES_NOTHING,
    },
  },
  '/api/auth/sign-out': {
    post: {
      ...PUBLIC,
      operationId: 'signOut',
      summary: 'Ends the session',
      parameters: [
        {
          name: 'X-Offscreen-Owner',
          in: 'header' as const,
          required: false,
          description:
            '`ownerTag` of `GET /api/me`; needed while there is a session.',
          schema: TEXT,
        },
      ],
      responses: {
        200: {
          description: 'The answer.',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['success'],
                properties: { success: { type: 'boolean' } },
              },
            },
          },
        },
      },
      ...REFUSES_SIGN_OUT,
    },
  },
};
