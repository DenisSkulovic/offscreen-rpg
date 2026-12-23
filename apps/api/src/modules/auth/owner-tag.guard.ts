import type { CanActivate, ExecutionContext } from '@nestjs/common';
import {
  applyDecorators,
  HttpException,
  Injectable,
  UseGuards,
} from '@nestjs/common';
import { ApiSecurity } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  OWNER_TAG_HEADER,
  checkOwnerTag,
  type OwnerTagCheck,
} from '@offscreen/authn';
import type { AuthenticatedRequest } from './auth.guard.js';

const REFUSALS = {
  missing: { status: 428, code: 'web_owner_required' },
  malformed: { status: 400, code: 'web_owner_malformed' },
  changed: { status: 409, code: 'web_owner_changed' },
} as const satisfies Record<
  Exclude<OwnerTagCheck, 'ok'>,
  { status: number; code: string }
>;

/** Raw header values: Node folds duplicates into one comma-joined string, so read `rawHeaders`. */
function ownerHeaderValues(request: Request): string[] {
  const values: string[] = [];
  for (let i = 0; i + 1 < request.rawHeaders.length; i += 2) {
    if (request.rawHeaders[i]?.toLowerCase() === OWNER_TAG_HEADER) {
      values.push(request.rawHeaders[i + 1] ?? '');
    }
  }
  return values;
}

function admit(request: AuthenticatedRequest, values: string[]): boolean {
  const result = checkOwnerTag(values, request.user.ownerTag);
  if (result === 'ok') {
    return true;
  }
  const { status, code } = REFUSALS[result];
  throw new HttpException({ code }, status);
}

/** Runs after `AuthGuard`: maps the package comparison result to the HTTP refusal. */
@Injectable()
export class OwnerTagGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return admit(request, ownerHeaderValues(request));
  }
}

/** For the event stream only: `EventSource` cannot send headers, so the tag is `?owner=`. */
@Injectable()
export class OwnerQueryTagGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const url = new URL(request.originalUrl, 'http://localhost');
    return admit(request, url.searchParams.getAll('owner'));
  }
}

/** A route or controller that needs the owner tag, and says so in the API's description. */
export const RequireOwnerTag = () =>
  applyDecorators(
    UseGuards(OwnerTagGuard),
    ApiSecurity({ session: [], ownerTag: [] }),
  );

/** The same for a stream or an image, which carries the tag as `?owner=`. */
export const RequireOwnerQueryTag = () =>
  applyDecorators(
    UseGuards(OwnerQueryTagGuard),
    ApiSecurity({ session: [], ownerTagInQuery: [] }),
  );
