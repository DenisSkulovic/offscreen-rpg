import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type {
  AdminCaller,
  AdminOperationsService,
  AdminResult,
} from '@offscreen/admin';
import {
  accountFreezeSchema,
  accountUsageSchema,
  adminAccountSchema,
  adminAccountsSchema,
  adminMeSchema,
  allowanceReceiptSchema,
  freezeReceiptSchema,
  platformFreezeSchema,
  spendingPageSchema,
  usageAccountsSchema,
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
import { RefusalError } from '../../http/problems/refusal.errors.js';
import { uuidParam, VALIDATE } from '../../http/validation.pipe.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { RequireOwnerTag } from '../auth/owner-tag.guard.js';
import { SessionCheckService } from '../auth/session-check.service.js';
import { ApiTags } from '@nestjs/swagger';
import { DescribeRoute } from '../../openapi/route-description.mapper.js';

export const ADMIN_OPERATIONS = Symbol('ADMIN_OPERATIONS');

/** Local staff routes. Grants, audit and every decision live in `@offscreen/admin`. */
@ApiTags('Local staff')
@Controller('admin')
@RequireOwnerTag()
export class AdminController {
  constructor(
    @Inject(ADMIN_OPERATIONS) private readonly admin: AdminOperationsService,
    private readonly checks: SessionCheckService,
  ) {}

  private caller(request: AuthenticatedRequest): AdminCaller {
    return {
      actorId: request.user.id,
      recheckSession: this.checks.recheck(request),
    };
  }

  private valueOrRefusal<T>(result: AdminResult<T>): T {
    if (!result.ok) {
      throw new RefusalError(result.code);
    }
    return result.value;
  }

  @Get('me')
  @DescribeRoute({
    summary: 'Reads what this operator may do',
    answer: adminMeSchema,
    refuses: ['forbidden'],
  })
  async me(@Req() request: AuthenticatedRequest) {
    return this.valueOrRefusal(await this.admin.me(this.caller(request)));
  }

  @Get('accounts')
  @DescribeRoute({
    summary: 'Lists the user accounts this operator may read',
    answer: adminAccountsSchema,
    refuses: ['forbidden', 'not_available'],
  })
  async accounts(@Req() request: AuthenticatedRequest) {
    return this.valueOrRefusal(
      await this.admin.listAccounts(this.caller(request)),
    );
  }

  @Get('accounts/:userId')
  @DescribeRoute({
    summary: 'Reads one user account',
    answer: adminAccountSchema,
    refuses: ['forbidden', 'not_available'],
  })
  async account(
    @Req() request: AuthenticatedRequest,
    @Param('userId', { schema: userIdSchema, pipes: [VALIDATE] })
    userId: string,
  ) {
    return this.valueOrRefusal(
      await this.admin.readAccount(this.caller(request), userId),
    );
  }

  @Get('accounts/:userId/usage')
  @DescribeRoute({
    summary: "Reads an account's limits and spending",
    answer: accountUsageSchema,
    refuses: ['forbidden', 'not_available'],
  })
  async usage(
    @Req() request: AuthenticatedRequest,
    @Param('userId', { schema: userIdSchema, pipes: [VALIDATE] })
    userId: string,
  ) {
    return this.valueOrRefusal(
      await this.admin.readUsage(this.caller(request), userId),
    );
  }

  @Get('accounts/:userId/usage/spending')
  @DescribeRoute({
    summary: "Lists more of an account's spending by scope",
    answer: spendingPageSchema,
    refuses: ['forbidden', 'not_available'],
  })
  async spending(
    @Req() request: AuthenticatedRequest,
    @Param('userId', { schema: userIdSchema, pipes: [VALIDATE] })
    userId: string,
    @Query({ schema: spendingQuerySchema, pipes: [VALIDATE] })
    query: SpendingQuery,
  ) {
    return this.valueOrRefusal(
      await this.admin.readSpending(this.caller(request), userId, query),
    );
  }

  @Get('accounts/:userId/usage/freeze')
  @DescribeRoute({
    summary: "Reads an account's freeze and the platform's",
    answer: accountFreezeSchema,
    refuses: ['forbidden', 'not_available'],
  })
  async freeze(
    @Req() request: AuthenticatedRequest,
    @Param('userId', { schema: userIdSchema, pipes: [VALIDATE] })
    userId: string,
  ) {
    return this.valueOrRefusal(
      await this.admin.readFreeze(this.caller(request), userId),
    );
  }

  @Put('accounts/:userId/usage/allowance/:commandId')
  @DescribeRoute({
    summary: "Sets an account's lifetime allowance",
    details:
      'The client chooses `commandId`; repeating the command with it changes nothing more. After `outcome_unknown`, repeat it.',
    answer: allowanceReceiptSchema,
    refuses: [
      'forbidden',
      'not_available',
      'allowance_revision_mismatch',
      'allowance_command_conflict',
      'allowance_unavailable',
      'outcome_unknown',
    ],
  })
  async setAllowance(
    @Req() request: AuthenticatedRequest,
    @Param('userId', { schema: userIdSchema, pipes: [VALIDATE] })
    targetUserId: string,
    @Param('commandId', { schema: uuidParam, pipes: [VALIDATE] })
    commandId: string,
    @Body({ schema: setAllowanceSchema, pipes: [VALIDATE] })
    change: SetAllowance,
  ) {
    return this.valueOrRefusal(
      await this.admin.setAllowance(this.caller(request), {
        ...change,
        targetUserId,
        commandId,
      }),
    );
  }

  @Get('usage-accounts')
  @DescribeRoute({
    summary: 'Lists every account that can spend',
    answer: usageAccountsSchema,
    refuses: ['forbidden', 'not_available'],
  })
  async usageAccounts(
    @Req() request: AuthenticatedRequest,
    @Query({ schema: usageAccountsQuerySchema, pipes: [VALIDATE] })
    query: UsageAccountsQuery,
  ) {
    return this.valueOrRefusal(
      await this.admin.listUsageAccounts(this.caller(request), query),
    );
  }

  @Get('freeze')
  @DescribeRoute({
    summary: 'Reads whether all spending is stopped',
    answer: platformFreezeSchema,
    refuses: ['forbidden', 'not_available'],
  })
  async platformFreeze(@Req() request: AuthenticatedRequest) {
    return this.valueOrRefusal(
      await this.admin.readPlatformFreeze(this.caller(request)),
    );
  }

  @Put('freeze/:commandId')
  @DescribeRoute({
    summary: 'Stops or resumes all spending',
    details:
      'The client chooses `commandId`; repeating the command with it changes nothing more. After `outcome_unknown`, repeat it.',
    answer: freezeReceiptSchema,
    refuses: [
      'forbidden',
      'freeze_revision_mismatch',
      'freeze_command_conflict',
      'outcome_unknown',
      'not_available',
    ],
  })
  async setPlatformFreeze(
    @Req() request: AuthenticatedRequest,
    @Param('commandId', { schema: uuidParam, pipes: [VALIDATE] })
    commandId: string,
    @Body({ schema: setPlatformFreezeSchema, pipes: [VALIDATE] })
    change: SetPlatformFreeze,
  ) {
    return this.valueOrRefusal(
      await this.admin.setPlatformFreeze(this.caller(request), {
        ...change,
        commandId,
      }),
    );
  }

  @Put('accounts/:userId/usage/freeze/:commandId')
  @DescribeRoute({
    summary: 'Stops or resumes the spending of one account',
    details:
      'The client chooses `commandId`; repeating the command with it changes nothing more. After `outcome_unknown`, repeat it.',
    answer: freezeReceiptSchema,
    refuses: [
      'forbidden',
      'not_available',
      'freeze_revision_mismatch',
      'freeze_command_conflict',
      'outcome_unknown',
    ],
  })
  async setFreeze(
    @Req() request: AuthenticatedRequest,
    @Param('userId', { schema: userIdSchema, pipes: [VALIDATE] })
    targetUserId: string,
    @Param('commandId', { schema: uuidParam, pipes: [VALIDATE] })
    commandId: string,
    @Body({ schema: setFreezeSchema, pipes: [VALIDATE] })
    change: SetFreeze,
  ) {
    return this.valueOrRefusal(
      await this.admin.setFreeze(this.caller(request), {
        ...change,
        targetUserId,
        commandId,
      }),
    );
  }
}
