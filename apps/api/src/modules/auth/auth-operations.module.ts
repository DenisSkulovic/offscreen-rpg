import { Global, Module } from '@nestjs/common';
import { AuthOperations } from './auth-operations.state.js';

/** One instance for the auth mount, the session guard and the readiness probe. */
@Global()
@Module({ providers: [AuthOperations], exports: [AuthOperations] })
export class AuthOperationsModule {}
