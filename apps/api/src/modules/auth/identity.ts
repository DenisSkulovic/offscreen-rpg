import {
  Controller,
  Get,
  Inject,
  Injectable,
  Optional,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import type { Auth } from './auth.js';
import { derivePlayerOwnerTag } from './web-owner-tag.js';
import { admitOwner, getWebV1Context } from './web-v1-context.js';

export const AUTH = Symbol('AUTH');

export type AuthenticatedUser = Readonly<{
  id: string;
  name: string;
  email: string;
}>;

/** Optional existing `CreateAppOptions.identity` resolver (legacy/fixed). */
export const LEGACY_IDENTITY = Symbol('LEGACY_IDENTITY');

/** Optional application-scoped web v1 authority; no default secret. */
export const WEB_V1_AUTHORITY = Symbol('WEB_V1_AUTHORITY');

export type WebV1Authority = Readonly<{
  signingSecret: string;
  localFixedIdentity: boolean;
}>;

export interface IdentityResolver {
  requireUser(headers: Request['headers']): Promise<AuthenticatedUser>;
}

export type PlayerProof = Readonly<{
  user: AuthenticatedUser;
  sessionId: string;
  sessionCreatedAt: unknown;
  ownerTag: string;
}>;

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

@Injectable()
export class IdentityService implements IdentityResolver {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Optional()
    @Inject(LEGACY_IDENTITY)
    private readonly legacy?: IdentityResolver,
    @Optional()
    @Inject(WEB_V1_AUTHORITY)
    private readonly webV1Authority?: WebV1Authority,
  ) {}

  async requireUser(headers: Request['headers']) {
    // A v1 request is admitted only through the guarded path, so the public
    // entry point cannot bypass owner-tag validation or the response tag.
    if (getWebV1Context(headers)) return this.requireGuardedPlayer(headers);
    if (this.legacy) return this.legacy.requireUser(headers);
    return this.requireNativeUser(headers);
  }

  private async requireNativeUser(headers: Request['headers']) {
    const session = await this.auth.api
      .getSession({
        headers: fromNodeHeaders(headers),
        query: { disableRefresh: true },
      })
      .catch(() => {
        // Driver errors can contain query parameters, including session tokens.
        throw new ServiceUnavailableException('Identity service unavailable');
      });
    if (!session) throw new UnauthorizedException();
    return {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
    };
  }

  /**
   * API-internal actual native proof for guarded web v1 admission. Observational:
   * refresh and cookie cache disabled. Ordinary callers share one resolution per
   * request via the context slot; `fresh` forces a new native resolution.
   */
  async resolvePlayerProof(
    headers: Request['headers'],
    fresh = false,
  ): Promise<PlayerProof> {
    const secret = this.webV1Authority?.signingSecret;
    if (!nonEmptyString(secret)) {
      throw new ServiceUnavailableException('Identity service unavailable');
    }
    const resolve = () => this.resolveNativePlayerProof(headers, secret);
    const context = getWebV1Context(headers);
    if (fresh || !context) return resolve();
    return context.resolve('player', resolve);
  }

  private async resolveNativePlayerProof(
    headers: Request['headers'],
    secret: string,
  ): Promise<PlayerProof> {
    const session = await this.auth.api
      .getSession({
        headers: fromNodeHeaders(headers),
        query: { disableRefresh: true, disableCookieCache: true },
      })
      .catch(() => {
        throw new ServiceUnavailableException('Identity service unavailable');
      });
    if (!session) throw new UnauthorizedException();
    const user = (session as { user?: Record<string, unknown> }).user;
    const native = (session as { session?: Record<string, unknown> }).session;
    if (
      !user ||
      !native ||
      !nonEmptyString(user.id) ||
      !nonEmptyString(user.name) ||
      !nonEmptyString(user.email) ||
      !nonEmptyString(native.id)
    ) {
      throw new ServiceUnavailableException('Identity service unavailable');
    }
    let ownerTag: string;
    try {
      ownerTag = derivePlayerOwnerTag(secret, {
        userId: user.id,
        sessionId: native.id,
      });
    } catch {
      throw new ServiceUnavailableException('Identity service unavailable');
    }
    return {
      user: { id: user.id, name: user.name, email: user.email },
      sessionId: native.id,
      sessionCreatedAt: native.createdAt,
      ownerTag,
    };
  }

  /**
   * Guarded v1 player admission: actual native session, optional local fixed
   * identity restriction, tag compare before any effect. Returns the safe DTO.
   */
  async requireGuardedPlayer(
    headers: Request['headers'],
    fresh = false,
  ): Promise<AuthenticatedUser> {
    const context = getWebV1Context(headers);
    if (!context) throw new UnauthorizedException();
    if (headers.authorization) throw new UnauthorizedException();
    const proof = await this.resolvePlayerProof(headers, fresh);
    if (this.webV1Authority?.localFixedIdentity) {
      if (!this.legacy) {
        throw new ServiceUnavailableException('Identity service unavailable');
      }
      // The fixed DTO is only an expected ID, never session proof.
      const fixed = await this.legacy.requireUser(headers);
      if (!fixed || fixed.id !== proof.user.id) {
        throw new UnauthorizedException();
      }
    }
    admitOwner(context, proof.ownerTag);
    return proof.user;
  }
}

@Controller('me')
export class IdentityController {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  @Get()
  async me(@Req() request: Request) {
    return this.identity.requireUser(request.headers);
  }
}
