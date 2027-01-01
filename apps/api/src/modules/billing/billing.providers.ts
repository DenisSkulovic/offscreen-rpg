import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import type {
  BillingServices,
  createBillingEventDispatcher,
} from '@offscreen/billing';
import { AuthOperations } from '../auth/auth-operations.state.js';

/** The billing runtime the module binds: Billing's services, its dispatcher and where Stripe returns. */
export interface BillingRuntime {
  readonly services: BillingServices;
  /** The Web membership page, `${origin}/account/billing`. */
  readonly returnUrl: string;
  readonly dispatcher: ReturnType<typeof createBillingEventDispatcher>;
}

export const BILLING = Symbol('BILLING');

/** Closes the connection to the broker once the events being handed over are through (API-58). */
@Injectable()
export class BillingDispatchLifecycle implements OnApplicationShutdown {
  constructor(
    @Inject(BILLING) private readonly billing: BillingRuntime,
    private readonly operations: AuthOperations,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    await this.operations.settled();
    await this.billing.dispatcher.close();
  }
}
