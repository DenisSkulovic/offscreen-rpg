import { DynamicModule, Module } from '@nestjs/common';
import type { Auth } from './auth.js';
import {
  AUTH,
  IdentityService,
  LEGACY_IDENTITY,
  WEB_V1_AUTHORITY,
  type IdentityResolver,
  type WebV1Authority,
} from './identity.js';
import { IdentityController } from './identity.controller.js';
import { WebV1SessionController } from './web-v1-session-controller.js';

/** Exact canonical Chamber loopback origin for the local fixed-identity mode. */
export const WEB_V1_LOCAL_FIXED_ORIGIN = 'http://127.0.0.1:3100';

export type WebV1AuthorityInput = Readonly<{
  origin: string;
  identity?: IdentityResolver | undefined;
  webOwnerHmacSecret?: string | undefined;
  webV1LocalFixedIdentity?: true | undefined;
}>;

/**
 * Immutable guarded web v1 authority from explicit server options only, or
 * undefined (v1 refuses). No default secret. A custom identity resolver is
 * admitted only by the explicit local fixed-identity flag with the canonical
 * loopback origin; configuration never comes from request data.
 */
export function resolveWebV1Authority(
  input: WebV1AuthorityInput,
): WebV1Authority | undefined {
  const secret = input.webOwnerHmacSecret;
  if (typeof secret !== 'string' || secret.length === 0) return undefined;
  if (input.webV1LocalFixedIdentity === true) {
    if (!input.identity || input.origin !== WEB_V1_LOCAL_FIXED_ORIGIN) {
      return undefined;
    }
    return Object.freeze({ signingSecret: secret, localFixedIdentity: true });
  }
  if (input.identity) return undefined;
  return Object.freeze({ signingSecret: secret, localFixedIdentity: false });
}

export type AuthModuleRegisterInput = Readonly<{
  auth: Auth;
  origin: string;
  identity?: IdentityResolver | undefined;
  webOwnerHmacSecret?: string | undefined;
  webV1LocalFixedIdentity?: true | undefined;
}>;

@Module({})
export class AuthModule {
  static register(input: AuthModuleRegisterInput): DynamicModule {
    const webV1Authority = resolveWebV1Authority(input);
    return {
      module: AuthModule,
      controllers: [IdentityController, WebV1SessionController],
      providers: [
        IdentityService,
        ...(input.identity
          ? [{ provide: LEGACY_IDENTITY, useValue: input.identity }]
          : []),
        ...(webV1Authority
          ? [{ provide: WEB_V1_AUTHORITY, useValue: webV1Authority }]
          : []),
        { provide: AUTH, useValue: input.auth },
      ],
      exports: [IdentityService],
    };
  }
}