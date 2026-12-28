import { Global, Module } from '@nestjs/common';
import { AuthOperations } from './auth-operations.state.js';

/** One instance for the auth mount, the session guard, the readiness probe and Stripe's webhook. */
@Global()
@Module({ providers: [AuthOperations], exports: [AuthOperations] })
export class AuthOperationsModule {}
