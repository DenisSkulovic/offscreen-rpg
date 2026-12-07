import type { DynamicModule } from '@nestjs/common';
import { Module } from '@nestjs/common';
import type { Auth } from '@offscreen/authn';
import { AUTH, AuthGuard } from './auth.guard.js';
import { OwnerTagGuard } from './owner-tag.guard.js';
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
        { provide: AUTH, useValue: input.auth },
      ],
      exports: [AuthGuard, OwnerTagGuard],
    };
  }
}
