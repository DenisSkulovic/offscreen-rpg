/**
 * Guarded web v1 native lifecycle adapter (NEXT-E1-04 T01).
 *
 * Realizes INTERFACES.md section B "Pinned realization (P1)". Internal
 * canonical `/api/session/refresh|sign-out`; it is NOT registered here (05
 * registers it) and refuses any request without a matching guarded v1 context.
 * Native responses are inspected server-side only; nothing native (body, URL,
 * token, session) is relayed, and cookies are forwarded individually only after
 * verified settlement.
 */
import {
  Controller,
  ForbiddenException,
  HttpCode,
  HttpException,
  Inject,
  NotFoundException,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import type { Auth } from './auth.js';
import { AUTH, IdentityService } from './identity.js';
import { getWebV1Context, setTransitionOwnerTag } from './web-v1-context.js';
import type { WebV1Mode } from './web-v1-protocol.js';

type NativeCall = (args: Record<string, unknown>) => Promise<unknown>;

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function unavailable(): HttpException {
  return new ServiceUnavailableException('Session service unavailable');
}

/** Sanitized mapping: preserve only 401/403/429; everything else is 503. */
function refusalFor(status: number): HttpException {
  if (status === 401) return new UnauthorizedException();
  if (status === 403) return new ForbiddenException();
  if (status === 429) {
    return new HttpException({ code: 'web_rate_limited' }, 429);
  }
  return unavailable();
}

/** Invoke a native call; the result must be a Response, else unavailable. */
async function nativeResponse(
  call: NativeCall,
  args: Record<string, unknown>,
): Promise<Response_> {
  let result: unknown;
  try {
    result = await call(args);
  } catch {
    // Native errors can carry tokens, cookies or URLs.
    throw unavailable();
  }
  if (!(result instanceof Response)) throw unavailable();
  return result;
}
type Response_ = globalThis.Response;

async function readJson(response: Response_): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw unavailable();
  }
}

@Controller('session')
export class WebV1SessionController {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  private getSession(): NativeCall {
    return (this.auth.api.getSession as unknown as NativeCall).bind(
      this.auth.api,
    );
  }

  private signOutCall(): NativeCall {
    return (this.auth.api.signOut as unknown as NativeCall).bind(this.auth.api);
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { original, context, ownerTag, sessionId, userId } =
      await this.admit(request, 'refresh');
    const response = await nativeResponse(this.getSession(), {
      headers: new Headers(original),
      asResponse: true,
      query: { disableCookieCache: true },
    });
    if (response.status !== 200) throw refusalFor(response.status);
    const body = await readJson(response);
    if (body === null) throw new UnauthorizedException();
    const session = (body as { session?: Record<string, unknown> } | undefined)
      ?.session;
    const user = (body as { user?: Record<string, unknown> } | undefined)?.user;
    if (
      typeof body !== 'object' ||
      !session ||
      !user ||
      !nonEmptyString(session.id) ||
      !nonEmptyString(user.id) ||
      !nonEmptyString(user.name) ||
      !nonEmptyString(user.email)
    ) {
      throw unavailable();
    }
    if (session.id !== sessionId || user.id !== userId) {
      // Native settled as another actor/session; never relay it.
      throw new UnauthorizedException();
    }
    const cookies = response.headers.getSetCookie();
    for (const cookie of cookies) res.append('Set-Cookie', cookie);
    setTransitionOwnerTag(context, ownerTag);
    return { id: user.id, name: user.name, email: user.email };
  }

  @Post('sign-out')
  @HttpCode(204)
  async signOut(
    @Req() request: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const { original, context, ownerTag } = await this.admit(
      request,
      'sign-out',
    );
    const response = await nativeResponse(this.signOutCall(), {
      headers: new Headers(original),
      asResponse: true,
      body: { disableRedirect: true },
    });
    if (response.status !== 200) throw refusalFor(response.status);
    if (response.headers.has('location')) throw unavailable();
    const body = await readJson(response);
    if (
      typeof body !== 'object' ||
      body === null ||
      (body as { success?: unknown }).success !== true
    ) {
      throw unavailable();
    }
    // Independent observational postcondition with the original credential.
    const after = await nativeResponse(this.getSession(), {
      headers: new Headers(original),
      asResponse: true,
      query: { disableRefresh: true, disableCookieCache: true },
    });
    if (after.status !== 200) throw unavailable();
    if ((await readJson(after)) !== null) throw unavailable();
    for (const cookie of response.headers.getSetCookie()) {
      res.append('Set-Cookie', cookie);
    }
    setTransitionOwnerTag(context, ownerTag);
  }

  /** Context + guarded admission before any native lifecycle call. */
  private async admit(request: Request, mode: WebV1Mode) {
    const context = getWebV1Context(request.headers);
    if (!context || context.purpose !== 'player' || context.mode !== mode) {
      throw new NotFoundException();
    }
    // Snapshot credentials before any await; never mutate the cookie header.
    const original = fromNodeHeaders(request.headers);
    await this.identity.requireGuardedPlayer(request.headers);
    const proof = await this.identity.resolvePlayerProof(request.headers);
    const ownerTag = context.admittedTag();
    if (!ownerTag || ownerTag !== proof.ownerTag) throw unavailable();
    return {
      original,
      context,
      ownerTag,
      sessionId: proof.sessionId,
      userId: proof.user.id,
    };
  }
}
