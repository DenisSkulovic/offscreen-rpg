import { Controller, Get, Inject, Req } from '@nestjs/common';
import type { Request } from 'express';
import { storytellerCatalogue } from '@offscreen/storyteller/profiles';
import { IdentityService } from '../auth/identity.js';
import { getWebV1Context } from '../auth/web-v1-context.js';

@Controller('storytellers')
export class StorytellersController {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  @Get()
  async list(@Req() request: Request) {
    // Guarded only for admitted web v1; absent context keeps the legacy
    // unauthenticated static catalogue.
    if (getWebV1Context(request.headers)) {
      await this.identity.requireGuardedPlayer(request.headers);
    }
    return { items: storytellerCatalogue.list() };
  }
}
