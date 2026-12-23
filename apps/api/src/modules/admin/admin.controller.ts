import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type {
  AdminCaller,
  AdminOperationsService,
  AdminResult,
} from '@offscreen/admin';
import {
  setAllowanceSchema,
  setFreezeSchema,
  setPlatformFreezeSchema,
  usageAccountsQuerySchema,
  spendingQuerySchema,
  userIdSchema,
  type SetAllowance,
  type SetFreeze,
  type SetPlatformFreeze,
  type UsageAccountsQuery,
  type SpendingQuery,
} from '@offscreen/admin/schemas';
import { SessionService } from '@offscreen/authn';
import { RefusalError } from '../../http/refusal-codes.js';
import { uuidParam, VALIDATE } from '../../http/validation.js';
import { AuthOperations } from '../auth/auth-operations.js';
import {
  recheckSession,
  type AuthenticatedRequest,
} from '../auth/auth.guard.js';
import { OwnerTagGuard } from '../auth/owner-tag.guard.js';

export const ADMIN_OPERATIONS = Symbol('ADMIN_OPERATIONS');

function valueOrRefusal<T>(result: AdminResult<T>): T {
  if (!result.ok) {
    throw new RefusalError(result.code);
  }
  return result.value;
}

/** Local staff routes. Grants, audit and every decision live in `@offscreen/admin`. */
@Controller('admin')
@UseGuards(OwnerTagGuard)
export class AdminController {
  constructor(
    @Inject(ADMIN_OPERATIONS) private readonly admin: AdminOperationsService,
    @Inject(SessionService) private readonly identity: SessionService,
    private readonly authOperations: AuthOperations,
  ) {}

  private caller(request: AuthenticatedRequest): AdminCaller {
    return {
      actorId: request.user.id,
      recheckSession: recheckSession(
        this.identity,
        this.authOperations,
        request,
      ),
    };
  }

  @Get('me')
  async me(@Req() request: AuthenticatedRequest) {
    return valueOrRefusal(await this.admin.me(this.caller(request)));
  }

  @Get('accounts')
  async accounts(@Req() request: AuthenticatedRequest) {
    return valueOrRefusal(await this.admin.listAccounts(this.caller(request)));
  }

  @Get('accounts/:userId')
  async account(
    @Req() request: AuthenticatedRequest,
    @Param('userId', { schema: userIdSchema, pipes: [VALIDATE] })
    userId: string,
  ) {
    return valueOrRefusal(
      await this.admin.readAccount(this.caller(request), userId),
    );
  }

  @Get('accounts/:userId/usage')
  async usage(
    @Req() request: AuthenticatedRequest,
    @Param('userId', { schema: userIdSchema, pipes: [VALIDATE] })
    userId: string,
  ) {
    return valueOrRefusal(
      await this.admin.readUsage(this.caller(request), userId),
    );
  }

  @Get('accounts/:userId/usage/spending')
  async spending(
    @Req() request: AuthenticatedRequest,
    @Param('userId', { schema: userIdSchema, pipes: [VALIDATE] })
    userId: string,
    @Query({ schema: spendingQuerySchema, pipes: [VALIDATE] })
    query: SpendingQuery,
  ) {
    return valueOrRefusal(
      await this.admin.readSpending(this.caller(request), userId, query),
    );
  }

  @Put('accounts/:userId/usage/allowance/:commandId')
  async setAllowance(
    @Req() request: AuthenticatedRequest,
    @Param('userId', { schema: userIdSchema, pipes: [VALIDATE] })
    targetUserId: string,
    @Param('commandId', { schema: uuidParam, pipes: [VALIDATE] })
    commandId: string,
    @Body({ schema: setAllowanceSchema, pipes: [VALIDATE] })
    change: SetAllowance,
  ) {
    return valueOrRefusal(
      await this.admin.setAllowance(this.caller(request), {
        ...change,
        targetUserId,
        commandId,
      }),
    );
  }

  @Get('usage-accounts')
  async usageAccounts(
    @Req() request: AuthenticatedRequest,
    @Query({ schema: usageAccountsQuerySchema, pipes: [VALIDATE] })
    query: UsageAccountsQuery,
  ) {
    return valueOrRefusal(
      await this.admin.listUsageAccounts(this.caller(request), query),
    );
  }

  @Get('freeze')
  async platformFreeze(@Req() request: AuthenticatedRequest) {
    return valueOrRefusal(
      await this.admin.readPlatformFreeze(this.caller(request)),
    );
  }

  @Put('freeze/:commandId')
  async setPlatformFreeze(
    @Req() request: AuthenticatedRequest,
    @Param('commandId', { schema: uuidParam, pipes: [VALIDATE] })
    commandId: string,
    @Body({ schema: setPlatformFreezeSchema, pipes: [VALIDATE] })
    change: SetPlatformFreeze,
  ) {
    return valueOrRefusal(
      await this.admin.setPlatformFreeze(this.caller(request), {
        ...change,
        commandId,
      }),
    );
  }

  @Put('accounts/:userId/usage/freeze/:commandId')
  async setFreeze(
    @Req() request: AuthenticatedRequest,
    @Param('userId', { schema: userIdSchema, pipes: [VALIDATE] })
    targetUserId: string,
    @Param('commandId', { schema: uuidParam, pipes: [VALIDATE] })
    commandId: string,
    @Body({ schema: setFreezeSchema, pipes: [VALIDATE] })
    change: SetFreeze,
  ) {
    return valueOrRefusal(
      await this.admin.setFreeze(this.caller(request), {
        ...change,
        targetUserId,
        commandId,
      }),
    );
  }
}
