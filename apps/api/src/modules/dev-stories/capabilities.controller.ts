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
import { PRIVATE_NO_STORE } from './dev-stories-http.js';
import {
  DEV_STORY_DEPENDENCIES,
  type DevStoryDependencies,
} from './dev-stories.providers.js';

@Controller('dev')
@UseGuards(AuthGuard, OwnerTagGuard)
export class CapabilitiesController {
  constructor(
    @Inject(DEV_STORY_DEPENDENCIES)
    private readonly dependencies: DevStoryDependencies,
  ) {}

  /** What the allowlist offers this user; it says nothing about any story. */
  @Get('capabilities')
  @Header('Cache-Control', PRIVATE_NO_STORE)
  capabilities(@Req() request: AuthenticatedRequest) {
    return devCapabilities(this.dependencies.inspection, {
      userId: request.user.id,
    });
  }
}
