import type { DynamicModule } from '@nestjs/common';
import { Module } from '@nestjs/common';
import type { Auth } from '@offscreen/authn';
import { AUTH, AuthGuard } from './auth.guard.js';
import { OwnerQueryTagGuard, OwnerTagGuard } from './owner-tag.guard.js';
import { IdentityController } from './identity.controller.js';

@Module({})
export class AuthModule {
  static register(input: Readonly<{ auth: Auth }>): DynamicModule {
    return {
      module: AuthModule,
      controllers: [IdentityController],
      providers: [
        AuthGuard,
        OwnerTagGuard,
        OwnerQueryTagGuard,
        { provide: AUTH, useValue: input.auth },
      ],
      // AUTH too: a guard is built in the module of the controller that names it.
      exports: [AuthGuard, OwnerTagGuard, OwnerQueryTagGuard, AUTH],
    };
  }
}
