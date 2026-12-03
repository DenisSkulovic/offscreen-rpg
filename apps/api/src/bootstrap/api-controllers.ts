import { IdentityController } from '../modules/auth/identity.js';
import { WebV1SessionController } from '../modules/auth/web-v1-session-controller.js';
import { TerminalAuthController } from '../modules/terminal-auth/controller.js';
import type { ApiOptionalExtension } from '../lab-host-contract.js';
import type { Type } from '@nestjs/common';

/** Nest controller registration: identity, web v1 lifecycle, terminal auth, optional lab extension. */
export function buildApiControllers(
  optionalExtension?: ApiOptionalExtension,
): Type<unknown>[] {
  return [
    IdentityController,
    WebV1SessionController,
    TerminalAuthController,
    ...(optionalExtension?.controllers ?? []),
  ];
}