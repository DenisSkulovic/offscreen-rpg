import {
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { type CheckoutResult, type PortalResult } from '@offscreen/billing';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { OwnerTagGuard } from '../auth/owner-tag.guard.js';
import { BILLING, type BillingRuntime } from './billing.providers.js';

const PRIVATE = 'private, no-store';

/** The session user's own membership (API-76): no route takes an account, price or customer. */
@Controller('billing')
@UseGuards(OwnerTagGuard)
export class BillingController {
  constructor(@Inject(BILLING) private readonly billing: BillingRuntime) {}

  @Get()
  @Header('Cache-Control', PRIVATE)
  read(@Req() request: AuthenticatedRequest) {
    return this.billing.services.membership.readBilling(request.user.id);
  }

  @Post('checkout')
  @HttpCode(200)
  async checkout(@Req() request: AuthenticatedRequest) {
    return this.redirect(
      await this.billing.services.checkout.startCheckout({
        userId: request.user.id,
        returnUrl: this.billing.returnUrl,
      }),
    );
  }

  @Post('portal')
  @HttpCode(200)
  async portal(@Req() request: AuthenticatedRequest) {
    return this.redirect(
      await this.billing.services.checkout.openPortal({
        userId: request.user.id,
        returnUrl: this.billing.returnUrl,
      }),
    );
  }

  @Post('refresh')
  @HttpCode(200)
  refresh(@Req() request: AuthenticatedRequest) {
    return this.billing.services.membership.refreshAccount(request.user.id);
  }

  private redirect(result: CheckoutResult | PortalResult): { url: string } {
    switch (result.status) {
      case 'redirect':
        return { url: result.url };
      case 'already_subscribed':
      case 'no_customer':
      case 'retry_later':
        throw new RefusalError(result.status);
      case 'failed':
        throw new RefusalError('billing_failed');
    }
  }
}
