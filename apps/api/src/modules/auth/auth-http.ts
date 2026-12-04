import express, {
  type Application,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { toNodeHandler } from 'better-auth/node';
import type { Auth } from '@offscreen/authn';
import type { AuthOperations } from './auth-operations.js';

/**
 * The three Better Auth operations the product uses, mounted by exact method and path.
 * Anything else under /api/auth (get-session, provider tokens, aliases, HEAD) never reaches
 * the SDK. Express routing is strict and case sensitive, so no alias spelling matches.
 */
export function mountAuthRoutes(
  server: Application,
  auth: Auth,
  operations: AuthOperations,
): void {
  const nativeHandler = toNodeHandler(auth);
  const handle = (request: Request, response: Response, next: NextFunction) => {
    let settled: Promise<unknown>;
    try {
      settled = operations.run(() => nativeHandler(request, response));
    } catch {
      response.status(503).json({ code: 'shutting_down' });
      return;
    }
    settled.catch(next);
  };
  const json = express.json({ limit: '64kb' });
  server.post('/api/auth/sign-in/social', json, handle);
  server.get('/api/auth/callback/github', handle);
  server.post('/api/auth/sign-out', json, handle);
}
