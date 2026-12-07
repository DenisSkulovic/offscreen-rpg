import {
  Controller,
  Get,
  Header,
  Inject,
  Req,
  UseGuards,
} from '@nestjs/common';
import { devCapabilities } from '@offscreen/story-play/inspection';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard.js';
import { OwnerTagGuard } from '../auth/owner-tag.guard.js';
import {
  DEV_SURFACE,
  PRIVATE_NO_STORE,
  type DevSurface,
} from './dev-surface.js';

@Controller('dev')
@UseGuards(AuthGuard, OwnerTagGuard)
export class CapabilitiesController {
  constructor(@Inject(DEV_SURFACE) private readonly surface: DevSurface) {}

  /** What the allowlist offers this user; it says nothing about any story. */
  @Get('capabilities')
  @Header('Cache-Control', PRIVATE_NO_STORE)
  capabilities(@Req() request: AuthenticatedRequest) {
    return devCapabilities(this.surface.inspection, {
      userId: request.user.id,
    });
  }
}
