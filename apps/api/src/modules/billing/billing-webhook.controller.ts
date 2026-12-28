import { z } from 'zod';
import { Controller, Inject, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import { AuthOperations } from '../auth/auth-operations.state.js';
import { Public } from '../auth/auth.guard.js';
import { BILLING, type BillingRuntime } from './billing.providers.js';
import { ApiBody, ApiHeader, ApiTags } from '@nestjs/swagger';
import { DescribeRoute } from '../../openapi/route-description.mapper.js';

const receivedSchema = z.strictObject({ received: z.literal(true) });

/**
 * Stripe's webhook (API-77, API-92). Its signature, not a session, authenticates it; the body arrives
 * raw (`request-pipeline.module.ts`). The event is stored before `200`, and processed after the response.
 */
@ApiTags('Billing')
@Controller('billing/webhook')
export class BillingWebhookController {
  constructor(
    @Inject(BILLING) private readonly billing: BillingRuntime,
    private readonly operations: AuthOperations,
  ) {}

  @Public()
  @Post()
  @ApiHeader({ name: 'Stripe-Signature', required: true })
  @ApiBody({
    description: 'The event, as the exact bytes Stripe signed.',
    schema: { type: 'object', additionalProperties: true },
  })
  @DescribeRoute({
    summary: "Receives Stripe's events",
    details: 'For Stripe only: its signature, not a session, admits it.',
    status: 200,
    answer: receivedSchema,
    refuses: ['invalid_signature', 'livemode_refused', 'invalid_request'],
  })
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
    if (result.kind !== 'accepted') {
      throw new RefusalError(result.code);
    }
    response.once('finish', () => {
      // A stop waits for it (API-58).
      this.operations.follow(
        stripeEvents.processEvent(result.eventId).catch(() => {
          // The event stays stored and unprocessed; the reconcile sweep retries it.
          this.billing.logger?.warn('billing event processing failed');
        }),
      );
    });
    return { received: true };
  }
}
