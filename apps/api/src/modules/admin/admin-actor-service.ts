import {
  Inject,
  Injectable,
  Optional,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import type { AdminSelfV1 } from '@offscreen/admin-interface/admin';
import {
  AdminSessionError,
  readAdminTokenFromCookieHeader,
  resourceKindForCapability,
  selectAdminCookieMode,
  type AdminAccess,
  type AdminActor,
  type AdminCapability,
  type AdminEnvironment,
  type AdminSessions,
} from '@offscreen/admin';
import type { Auth } from '../auth/auth.js';
import {
  AUTH,
  IdentityService,
  WEB_V1_AUTHORITY,
  type WebV1Authority,
} from '../auth/identity.js';
import { deriveStaffOwnerTag } from '../auth/web-owner-tag.js';
import {
  admitOwner,
  getWebV1Context,
  type WebV1Context,
} from '../auth/web-v1-context.js';
import {
  adminError,
  mapAdminError,
  mapAdminHttpError,
} from './admin-http-errors.js';

export const ADMIN_SESSIONS = Symbol('ADMIN_SESSIONS');
export const ADMIN_ACCESS = Symbol('ADMIN_ACCESS');
export const ADMIN_PLAYER_READS = Symbol('ADMIN_PLAYER_READS');
export const ADMIN_DIAGNOSTICS = Symbol('ADMIN_DIAGNOSTICS');
export const ADMIN_USAGE = Symbol('ADMIN_USAGE');
export const ADMIN_AUDIT = Symbol('ADMIN_AUDIT');
export const ADMIN_CASES = Symbol('ADMIN_CASES');
export const ADMIN_SITUATION = Symbol('ADMIN_SITUATION');
export const ADMIN_ORIGIN = Symbol('ADMIN_ORIGIN');
export const ADMIN_ENVIRONMENT = Symbol('ADMIN_ENVIRONMENT');

export type AuthProof = Readonly<{
  userId: string;
  sessionId: string;
  sessionCreatedAt: Date;
}>;

/** Request-local admitted staff identity shared by capability and domain checks. */
export type AdmittedStaff = Readonly<{
  actor: AdminActor;
  self: AdminSelfV1;
  proof: AuthProof;
  token: string;
}>;

function parseSessionCreatedAt(createdAt: unknown): Date {
  if (!(createdAt instanceof Date) && typeof createdAt !== 'string') {
    throw new HttpException(
      adminError('step_up_required'),
      HttpStatus.FORBIDDEN,
    );
  }
  const parsed = createdAt instanceof Date ? createdAt : new Date(createdAt);
  if (Number.isFinite(parsed.getTime()) === false) {
    throw new HttpException(
      adminError('step_up_required'),
      HttpStatus.FORBIDDEN,
    );
  }
  return parsed;
}

@Injectable()
export class AdminActorService {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(ADMIN_SESSIONS) private readonly sessions: AdminSessions,
    @Inject(ADMIN_ACCESS) private readonly access: AdminAccess,
    @Inject(ADMIN_ORIGIN) private readonly origin: string,
    @Inject(ADMIN_ENVIRONMENT) private readonly environment: AdminEnvironment,
    @Optional()
    @Inject(WEB_V1_AUTHORITY)
    private readonly webV1Authority?: WebV1Authority,
    @Optional()
    @Inject(IdentityService)
    private readonly identity?: IdentityService,
  ) {}

  /** Guarded web v1 context for this request, or undefined (legacy behavior). */
  v1Context(request: Request): WebV1Context | undefined {
    return getWebV1Context(request.headers);
  }

  private v1Secret(): string {
    const secret = this.webV1Authority?.signingSecret;
    if (typeof secret !== 'string' || secret.length === 0) {
      throw new ServiceUnavailableException('Identity service unavailable');
    }
    return secret;
  }

  /** Staff incarnation tag for an actual actor; invalid authority is a sanitized 503. */
  deriveStaffTag(actor: AdminActor): string {
    const secret = this.v1Secret();
    try {
      return deriveStaffOwnerTag(secret, {
        authUserId: actor.authUserId,
        authSessionId: actor.authSessionId,
        adminSessionId: actor.adminSessionId,
        staffPrincipalId: actor.staffPrincipalId,
        accessEpoch: actor.accessEpoch,
      });
    } catch {
      throw new ServiceUnavailableException('Identity service unavailable');
    }
  }

  /**
   * Proof for staff enter. Legacy: native base proof. v1: the shared admitted
   * native player proof (one resolution, native createdAt), with the fixed-user
   * restriction and player tag compare done before any enter effect.
   */
  async requireEnterProof(request: Request): Promise<AuthProof> {
    const context = this.v1Context(request);
    if (!context) return this.requireAuthProof(request.headers);
    this.v1Secret();
    if (!this.identity) {
      throw new ServiceUnavailableException('Identity service unavailable');
    }
    await this.identity.requireGuardedPlayer(request.headers);
    const player = await this.identity.resolvePlayerProof(request.headers);
    return {
      userId: player.user.id,
      sessionId: player.sessionId,
      sessionCreatedAt: parseSessionCreatedAt(player.sessionCreatedAt),
    };
  }

  deploymentEnvironment(): AdminEnvironment {
    return this.environment;
  }

  async requireAuthProof(headers: Request['headers']): Promise<AuthProof> {
    const session = await this.auth.api
      .getSession({
        headers: fromNodeHeaders(headers),
        query: { disableRefresh: true },
      })
      .catch(() => {
        throw new ServiceUnavailableException('Identity service unavailable');
      });
    if (!session?.session || !session.user) {
      throw new HttpException(
        adminError('unauthenticated'),
        HttpStatus.UNAUTHORIZED,
      );
    }
    const parsedCreatedAt = parseSessionCreatedAt(session.session.createdAt);
    return {
      userId: session.user.id,
      sessionId: session.session.id,
      sessionCreatedAt: parsedCreatedAt,
    };
  }

  cookieMode() {
    return selectAdminCookieMode(this.origin);
  }

  readToken(request: Request): string | null {
    return readAdminTokenFromCookieHeader(
      request.headers.cookie,
      this.cookieMode(),
    );
  }

  async requireStaffActor(
    request: Request,
  ): Promise<{ actor: AdminActor; self: AdminSelfV1 }> {
    const { actor, self } = await this.requireStaffSession(request);
    return { actor, self };
  }

  /**
   * Admitted staff identity. v1: resolved once per request (memoized in the
   * context), tag compared before any idle touch; bootstrap and exit never
   * touch. Legacy: unchanged resolution.
   */
  async requireStaffSession(request: Request): Promise<AdmittedStaff> {
    const context = this.v1Context(request);
    if (context) {
      return context.resolve('staff', () =>
        this.resolveStaffV1(request, context),
      );
    }
    const proof = await this.requireAuthProof(request.headers);
    const token = this.readToken(request);
    if (!token) {
      throw new HttpException(
        adminError('staff_session_required'),
        HttpStatus.FORBIDDEN,
      );
    }
    try {
      const { actor, self } = await this.sessions.resolve({
        token,
        authUserId: proof.userId,
        authSessionId: proof.sessionId,
      });
      const workspaceFamilies = await this.access.workspaceFamilies(
        actor.staffPrincipalId,
      );
      return {
        actor,
        self: { ...self, workspaceFamilies },
        proof,
        token,
      };
    } catch (error) {
      throw mapAdminError(error);
    }
  }

  private async resolveStaffV1(
    request: Request,
    context: WebV1Context,
  ): Promise<AdmittedStaff> {
    this.v1Secret();
    const proof = await this.requireAuthProof(request.headers);
    const token = this.readToken(request);
    if (!token) {
      throw new HttpException(
        adminError('staff_session_required'),
        HttpStatus.FORBIDDEN,
      );
    }
    const touch = !(
      context.mode === 'bootstrap' || context.mode === 'staff-exit'
    );
    try {
      const { actor, self } = await this.sessions.resolve({
        token,
        authUserId: proof.userId,
        authSessionId: proof.sessionId,
        touch,
        admit: (candidate) => {
          admitOwner(context, this.deriveStaffTag(candidate));
        },
      });
      const workspaceFamilies = await this.access.workspaceFamilies(
        actor.staffPrincipalId,
      );
      return {
        actor,
        self: { ...self, workspaceFamilies },
        proof,
        token,
      };
    } catch (error) {
      throw mapAdminHttpError(error);
    }
  }

  async requireStaff(request: Request): Promise<AdminSelfV1> {
    return (await this.requireStaffActor(request)).self;
  }

  /**
   * Deny-by-default capability gate. Missing authority → privacy 404.
   * Unknown capability strings → 403.
   */
  async requireCapability(
    request: Request,
    input: {
      capability: AdminCapability;
      resourceKind?: string;
      resourceId?: string | null;
      environment: AdminEnvironment;
      caseId?: string | null;
      /** Customer resource lookups hide denial as 404; staff/meta use 403. */
      hideDenialAsNotFound?: boolean;
    },
  ): Promise<{ actor: AdminActor; decisionId: string }> {
    const { actor } = await this.requireStaffActor(request);
    try {
      const result = await this.access.requireCapability(actor, {
        capability: input.capability,
        resourceKind:
          input.resourceKind ?? resourceKindForCapability(input.capability),
        resourceId: input.resourceId ?? null,
        environment: input.environment,
        caseId: input.caseId ?? null,
      });
      return { actor, decisionId: result.decisionId };
    } catch (error) {
      if (
        error instanceof AdminSessionError &&
        error.code === 'not_authorized' &&
        input.hideDenialAsNotFound !== false
      ) {
        throw new HttpException(adminError('not_found'), HttpStatus.NOT_FOUND);
      }
      throw mapAdminError(error);
    }
  }
}
