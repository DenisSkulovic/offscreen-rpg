import type { Provider, Type } from '@nestjs/common';
import { IdentityService } from './modules/auth/identity.js';

export { IdentityService };

/**
 * Production API extension point. Callers supply Nest controllers and
 * providers; this module does not import Lab Support or construct Lab services.
 */
export type ApiOptionalExtension = {
  controllers: Type<unknown>[];
  providers: Provider[];
};