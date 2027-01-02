import { HttpException } from '@nestjs/common';
import express, {
  type Application,
  type RequestHandler,
  type Request,
  type Response,
} from 'express';
import { toNodeHandler } from '@offscreen/authn';
import type { Auth } from '@offscreen/authn';
import { signOutTagRefusal } from '../../http/problems/refusal.rules.js';
import type { ProblemClient } from '../../http/problems/problem.client.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import type { AuthOperations } from './auth-operations.state.js';

/**
 * The three Better Auth operations the product uses, mounted by exact method and path.
 * Anything else under /api/auth (get-session, provider tokens, aliases, HEAD) never reaches
 * the SDK. Express routing is strict and case sensitive, so no alias spelling matches.
 */
export function mountAuthRoutes(
  server: Application,
  {
    auth,
    operations,
    limit,
    admit,
    problems,
  }: Readonly<{
    auth: Auth;
    operations: AuthOperations;
    /** The per-address rate limit of these public routes. */
    limit: RequestHandler;
    /** Refuses a body that is not JSON: Better Auth reads, without a limit, what no parser has. */
    admit: RequestHandler;
    problems: ProblemClient;
  }>,
): void {
  const nativeHandler = toNodeHandler({
    handler: async (request) => {
      const answer = await auth.handler(request);
      if (answer.status >= 400) {
        // Only the status, and our own code where one says why (API-100): the SDK's own code and
        // message stay inside (API-41, API-42).
        const body: unknown = await answer.json().catch(() => null);
        const code = signOutTagRefusal(
          typeof body === 'object' && body !== null && 'code' in body
            ? body.code
            : undefined,
        );
        throw new HttpException(code ? { code } : {}, answer.status);
      }
      return answer;
    },
  });
  const handle = (request: Request, response: Response) => {
    let settled: Promise<unknown>;
    try {
      settled = operations.run(() => nativeHandler(request, response));
    } catch {
      problems.send(new RefusalError('unavailable'), request, response);
      return;
    }
    settled.catch((error: unknown) => {
      problems.send(error, request, response);
    });
  };
  const json = express.json({ limit: '64kb', inflate: false });
  server.post('/api/auth/sign-in/social', limit, admit, json, handle);
  server.get('/api/auth/callback/github', limit, handle);
  server.post('/api/auth/sign-out', limit, admit, json, handle);
}
