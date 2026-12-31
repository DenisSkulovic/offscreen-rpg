import { AccountClosureService } from '@offscreen/authn';
import { accountClosureSchema } from '@offscreen/authn/schemas';
import {
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import {
  DescribeEmpty,
  DescribeRoute,
} from '../../openapi/route-description.mapper.js';
import { ClosedAccountAllowed } from './auth.guard.js';
import { RequireOwnerTag } from './owner-tag.guard.js';
import type { AuthenticatedRequest } from './session-check.service.js';

/** What the session of a closed account may do besides signing out (API-131, API-132). */
@ApiTags('Sign-in')
@Controller('account')
@ClosedAccountAllowed()
export class AccountClosureController {
  constructor(
    @Inject(AccountClosureService)
    private readonly closures: AccountClosureService,
  ) {}

  @Get('closure')
  @Header('Cache-Control', 'private, no-store')
  @DescribeRoute({
    summary: 'Reads the closure of the signed-in account',
    details:
      'For a closed account, which `GET /api/me` answers with 401. Its `ownerTag` is what restoring and signing out need.',
    answer: accountClosureSchema,
    refuses: ['not_available'],
  })
  read(@Req() { user, closure }: AuthenticatedRequest) {
    if (closure === undefined) {
      throw new RefusalError('not_available');
    }
    const { name, email, ownerTag, accountTag } = user;
    return {
      name,
      email,
      ownerTag,
      accountTag,
      closedAt: closure.closedAt.toISOString(),
      restorableUntil: closure.restorableUntil.toISOString(),
    };
  }

  @Post('restoration')
  @HttpCode(204)
  @RequireOwnerTag()
  @DescribeEmpty({
    summary: 'Restores the signed-in account',
    details:
      'Ends every other session of the account. An account that is not closed is left as it is.',
    refuses: ['restore_expired'],
  })
  async restore(@Req() { user, closure }: AuthenticatedRequest) {
    if (
      closure !== undefined &&
      (await this.closures.restore(user.id, closure.sessionId)) === 'expired'
    ) {
      throw new RefusalError('restore_expired');
    }
  }
}
