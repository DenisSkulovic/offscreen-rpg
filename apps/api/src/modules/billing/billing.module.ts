import { Module, type DynamicModule } from '@nestjs/common';
import { BillingController } from './billing.controller.js';
import { BillingWebhookController } from './billing-webhook.controller.js';
import {
  BILLING,
  BillingDispatchLifecycle,
  type BillingRuntime,
} from './billing.providers.js';

/** Registered only when billing is configured (API-75). */
@Module({})
export class BillingModule {
  static register(input: {
    auth: DynamicModule;
    billing: BillingRuntime;
  }): DynamicModule {
    return {
      module: BillingModule,
      imports: [input.auth],
      controllers: [BillingController, BillingWebhookController],
      providers: [
        { provide: BILLING, useValue: input.billing },
        BillingDispatchLifecycle,
      ],
    };
  }
}
