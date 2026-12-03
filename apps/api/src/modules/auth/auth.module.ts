import { DynamicModule, Module } from '@nestjs/common';
import type { Auth } from './auth.js';
import { AUTH, IdentityService } from './identity.js';
import { AuthOperations } from './auth-operations.js';
import { AuthGuard } from './auth.guard.js';
import { IdentityController } from './identity.controller.js';

export type AuthModuleRegisterInput = Readonly<{
  auth: Auth;
}>;

@Module({})
export class AuthModule {
  static register(input: AuthModuleRegisterInput): DynamicModule {
    return {
      module: AuthModule,
      controllers: [IdentityController],
      providers: [
        AuthOperations,
        IdentityService,
        AuthGuard,
        { provide: AUTH, useValue: input.auth },
      ],
      exports: [AuthOperations, IdentityService, AuthGuard],
    };
  }
}
