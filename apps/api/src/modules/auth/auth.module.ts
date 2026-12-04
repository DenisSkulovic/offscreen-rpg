import { DynamicModule, Module } from '@nestjs/common';
import type { Auth } from '@offscreen/authn';
import { AUTH, AuthGuard } from './auth.guard.js';
import { IdentityController } from './identity.controller.js';

@Module({})
export class AuthModule {
  static register(input: Readonly<{ auth: Auth }>): DynamicModule {
    return {
      module: AuthModule,
      controllers: [IdentityController],
      providers: [AuthGuard, { provide: AUTH, useValue: input.auth }],
      exports: [AuthGuard],
    };
  }
}
