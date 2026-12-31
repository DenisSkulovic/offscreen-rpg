import type { DynamicModule } from '@nestjs/common';
import { Module } from '@nestjs/common';
import { AccountClosureService, SessionService } from '@offscreen/authn';
import { OwnerQueryTagGuard, OwnerTagGuard } from './owner-tag.guard.js';
import { AccountClosureController } from './account-closure.controller.js';
import { IdentityController } from './identity.controller.js';
import { SessionCheckService } from './session-check.service.js';

@Module({})
export class AuthModule {
  static register(
    input: Readonly<{
      sessions: SessionService;
      closures: AccountClosureService;
    }>,
  ): DynamicModule {
    return {
      module: AuthModule,
      controllers: [IdentityController, AccountClosureController],
      providers: [
        OwnerTagGuard,
        OwnerQueryTagGuard,
        { provide: SessionService, useValue: input.sessions },
        { provide: AccountClosureService, useValue: input.closures },
        SessionCheckService,
      ],
      // SessionCheckService too: AuthGuard and the event and staff controllers are built outside this module.
      exports: [OwnerTagGuard, OwnerQueryTagGuard, SessionCheckService],
    };
  }
}
