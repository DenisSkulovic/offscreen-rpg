import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from './auth.guard.js';

@Controller('me')
@UseGuards(AuthGuard)
export class IdentityController {
  @Get()
  me(@Req() request: AuthenticatedRequest) {
    return request.user;
  }
}
