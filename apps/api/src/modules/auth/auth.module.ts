import type { DynamicModule } from '@nestjs/common';
import { Module } from '@nestjs/common';
import { SessionService } from '@offscreen/authn';
import { OwnerQueryTagGuard, OwnerTagGuard } from './owner-tag.guard.js';
import { IdentityController } from './identity.controller.js';
import { SessionCheckService } from './session-check.service.js';

@Module({})
export class AuthModule {
  static register(
    input: Readonly<{ sessions: SessionService }>,
  ): DynamicModule {
    return {
      module: AuthModule,
      controllers: [IdentityController],
      providers: [
        OwnerTagGuard,
        OwnerQueryTagGuard,
        { provide: SessionService, useValue: input.sessions },
        SessionCheckService,
      ],
      // SessionCheckService too: AuthGuard and the event and staff controllers are built outside this module.
      exports: [OwnerTagGuard, OwnerQueryTagGuard, SessionCheckService],
    };
  }
}
