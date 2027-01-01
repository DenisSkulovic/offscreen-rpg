import { z } from 'zod';
import { billingViewSchema } from '@offscreen/billing/schemas';
import { Controller, Get, Header, Inject, Post, Req } from '@nestjs/common';
import { type CheckoutResult, type PortalResult } from '@offscreen/billing';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { RequireOwnerTag } from '../auth/owner-tag.guard.js';
import { BILLING, type BillingRuntime } from './billing.providers.js';
import { ApiTags } from '@nestjs/swagger';
import { DescribeRoute } from '../../openapi/route-description.mapper.js';

/** Where Stripe continues. */
const redirectSchema = z.strictObject({ url: z.url() });
const PRIVATE = 'private, no-store';

/** The session user's own membership (API-76): no route takes an account, price or customer. */
@ApiTags('Billing')
@Controller('billing')
@RequireOwnerTag()
export class BillingController {
  constructor(@Inject(BILLING) private readonly billing: BillingRuntime) {}

  @Get()
  @Header('Cache-Control', PRIVATE)
  @DescribeRoute({
    summary: 'Reads the membership',
    details: 'From the stored state; it never asks Stripe.',
    answer: billingViewSchema,
    refuses: [],
  })
  read(@Req() request: AuthenticatedRequest) {
    return this.billing.services.membership.readBilling(request.user.id);
  }

  @Post('checkout')
  @DescribeRoute({
    summary: 'Starts a Stripe checkout for the membership',
    status: 200,
    answer: redirectSchema,
    refuses: [
      'already_subscribed',
      'membership_ending',
      'retry_later',
      'billing_failed',
    ],
  })
  async checkout(@Req() request: AuthenticatedRequest) {
    return this.redirect(
      await this.billing.services.checkout.startCheckout({
        userId: request.user.id,
        returnUrl: this.billing.returnUrl,
      }),
    );
  }

  @Post('portal')
  @DescribeRoute({
    summary: 'Opens the Stripe page that manages the membership',
    status: 200,
    answer: redirectSchema,
    refuses: [
      'no_customer',
      'membership_ending',
      'retry_later',
      'billing_failed',
    ],
  })
  async portal(@Req() request: AuthenticatedRequest) {
    return this.redirect(
      await this.billing.services.checkout.openPortal({
        userId: request.user.id,
        returnUrl: this.billing.returnUrl,
      }),
    );
  }

  @Post('refresh')
  @DescribeRoute({
    summary: 'Reads the membership again from Stripe',
    status: 200,
    answer: billingViewSchema,
    refuses: [],
  })
  refresh(@Req() request: AuthenticatedRequest) {
    return this.billing.services.membership.refreshAccount(request.user.id);
  }

  private redirect(result: CheckoutResult | PortalResult): { url: string } {
    switch (result.kind) {
      case 'redirect':
        return { url: result.url };
      case 'already_subscribed':
      case 'no_customer':
      case 'retry_later':
        throw new RefusalError(result.kind);
      case 'ending':
        throw new RefusalError('membership_ending');
      case 'failed':
        throw new RefusalError('billing_failed');
    }
  }
}
