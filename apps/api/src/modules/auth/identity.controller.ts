import { Controller, Get, Inject, Req } from '@nestjs/common';
import type { Request } from 'express';
import { IdentityService } from './identity.js';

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