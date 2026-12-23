import type { DynamicModule } from '@nestjs/common';
import { Module } from '@nestjs/common';
import { SessionService } from '@offscreen/authn';
import { OwnerQueryTagGuard, OwnerTagGuard } from './owner-tag.guard.js';
import { IdentityController } from './identity.controller.js';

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
      ],
      // SessionService too: a guard is built in the module of the controller that names it.
      exports: [OwnerTagGuard, OwnerQueryTagGuard, SessionService],
    };
  }
}
