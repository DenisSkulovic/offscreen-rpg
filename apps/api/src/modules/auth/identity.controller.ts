import { currentUserSchema } from '@offscreen/authn/schemas';
import { Controller, Get, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from './auth.guard.js';
import { ApiTags } from '@nestjs/swagger';
import { DescribeRoute } from '../../openapi/route-description.mapper.js';

@ApiTags('Sign-in')
@Controller('me')
export class IdentityController {
  @Get()
  @DescribeRoute({
    summary: 'Reads the signed-in user',
    details: 'Its `ownerTag` is what other routes need.',
    answer: currentUserSchema,
    refuses: [],
  })
  me(@Req() request: AuthenticatedRequest) {
    return request.user;
  }
}
