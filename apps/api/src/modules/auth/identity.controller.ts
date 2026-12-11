import { Controller, Get, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from './auth.guard.js';

@Controller('me')
export class IdentityController {
  @Get()
  me(@Req() request: AuthenticatedRequest) {
    return request.user;
  }
}
