import express, {
  type Application,
  type Request,
  type Response,
} from 'express';
import { toNodeHandler } from '@offscreen/authn';
import type { Auth } from '@offscreen/authn';
import type { Logger } from '@offscreen/observability';
import { sendProblem } from '../../http/problem-details.filter.js';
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
  logger?: Logger,
): void {
  const nativeHandler = toNodeHandler(auth);
  const handle = (request: Request, response: Response) => {
    let settled: Promise<unknown>;
    try {
      settled = operations.run(() => nativeHandler(request, response));
    } catch {
      response.status(503).json({ code: 'shutting_down' });
      return;
    }
    settled.catch((error: unknown) => {
      sendProblem(error, request, response, logger);
    });
  };
  const json = express.json({ limit: '64kb' });
  server.post('/api/auth/sign-in/social', json, handle);
  server.get('/api/auth/callback/github', handle);
  server.post('/api/auth/sign-out', json, handle);
}
