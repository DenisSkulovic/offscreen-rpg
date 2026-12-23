import { Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import { Public } from '../auth/auth.guard.js';
import { BILLING, type BillingRuntime } from './billing.providers.js';

/**
 * Stripe's webhook (API-77). Its signature, not a session, authenticates it; the body arrives
 * raw (`request-pipeline.module.ts`). The event is stored before `200`, and processed after the response.
 */
@Controller('billing/webhook')
export class BillingWebhookController {
  constructor(@Inject(BILLING) private readonly billing: BillingRuntime) {}

  @Public()
  @Post()
  @HttpCode(200)
  async receive(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ received: true }> {
    const body: unknown = request.body;
    if (!Buffer.isBuffer(body)) {
      throw new RefusalError('unsupported_media_type');
    }
    const { stripeEvents } = this.billing.services;
    const result = await stripeEvents.receiveEvent(
      body,
      request.header('stripe-signature'),
    );
    if (result.status !== 'accepted') {
      throw new RefusalError(result.status);
    }
    response.once('finish', () => {
      stripeEvents.processEvent(result.eventId).catch(() => {
        // The event stays stored and unprocessed; the reconcile sweep retries it.
        this.billing.logger?.warn('billing event processing failed');
      });
    });
    return { received: true };
  }
}
