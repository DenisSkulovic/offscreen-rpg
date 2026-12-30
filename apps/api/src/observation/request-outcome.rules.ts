// How a finished or abandoned request is described, shared by the request log, metric and
// span so that they cannot disagree.
import type { IncomingMessage, ServerResponse } from 'node:http';

const METHODS = new Set([
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
]);

/**
 * The route templates telemetry may name, by method. Not a routing table: it changes nothing
 * about what the API serves. A route missing here is only reported without a name. The
 * Collector admits the same pairs (`infra/platform/observability/dev/collector.yaml`).
 */
const ROUTES: Readonly<Record<string, ReadonlySet<string>>> = {
  GET: new Set([
    '/healthz/live',
    '/healthz/ready',
    '/api/me',
    '/api/auth/callback/github',
    '/api/admin/me',
    '/api/admin/accounts',
    '/api/admin/accounts/:userId',
    '/api/admin/accounts/:userId/usage',
    '/api/admin/accounts/:userId/usage/spending',
    '/api/admin/accounts/:userId/usage/freeze',
    '/api/admin/usage-accounts',
    '/api/admin/freeze',
    '/api/billing',
    '/api/collections',
    '/api/collections/:collectionId/editions/:edition/documents',
    '/api/collections/:collectionId/editions/:edition/documents/:documentId',
    '/api/dev/capabilities',
    '/api/dev/stories/:storyId/steps',
    '/api/dev/stories/:storyId/passages/:number/changes',
    '/api/dev/stories/:storyId/events',
    '/api/storyteller/profiles',
    '/api/starter/templates',
    '/api/stories',
    '/api/stories/start-offer',
    '/api/stories/starts/:clientKey',
    '/api/stories/:storyId',
    '/api/stories/:storyId/passages',
    '/api/stories/:storyId/passages/:number',
    '/api/stories/:storyId/passages/:number/illustration',
    '/api/stories/:storyId/passages/:number/illustrations/:offer',
    '/api/stories/:storyId/passages/:number/library',
    '/api/stories/:storyId/passages/:number/library/:documentId',
    '/api/stories/:storyId/passages/:number/library/:documentId/history',
    '/api/stories/:storyId/events',
    '/api/stories/:storyId/prompts',
  ]),
  POST: new Set([
    '/api/auth/sign-in/social',
    '/api/auth/sign-out',
    '/api/billing/checkout',
    '/api/billing/portal',
    '/api/billing/refresh',
    '/api/billing/webhook',
    '/api/stories',
    '/api/stories/:storyId/passages/:number/choice',
    '/api/stories/:storyId/passages/:number/illustration',
    '/api/stories/:storyId/passages/:number/illustrations/:offer',
    '/api/stories/:storyId/attempts/:attemptId/retry',
    '/api/stories/:storyId/steps/:stepId/setup',
    '/api/stories/:storyId/prompt',
    '/api/stories/:storyId/setups/:setup/keep',
    '/api/stories/:storyId/setups/:setup/first-passage',
  ]),
  PUT: new Set([
    '/api/stories/:storyId/name',
    '/api/admin/accounts/:userId/usage/allowance/:commandId',
    '/api/admin/accounts/:userId/usage/freeze/:commandId',
    '/api/admin/freeze/:commandId',
  ]),
};

/** Whether telemetry may name this route for this method. */
export const isListedRoute = (method: string, route: string) =>
  ROUTES[method]?.has(route) ?? false;

/** A request span's name: the method, then the route template if there is one. */
export const requestSpanName = (method: string, route?: string) => {
  const name = method === '_OTHER' ? 'HTTP' : method;
  return route === undefined ? name : `${name} ${route}`;
};

/**
 * The template of the route Express matched, if it is a listed one for this method. Read it
 * when the response ends: nothing is matched yet when the middleware runs. It is never built
 * from the URL. A match does not mean the controller ran.
 */
export function knownRoute(req: IncomingMessage): string | undefined {
  const route: unknown = Reflect.get(req, 'route');
  const path: unknown =
    typeof route === 'object' && route !== null
      ? Reflect.get(route, 'path')
      : undefined;
  return typeof path === 'string' && isListedRoute(req.method ?? '', path)
    ? path
    : undefined;
}

/** The method if it is one of the known ones; each signal names the rest its own way. */
export const knownMethod = (req: IncomingMessage) =>
  METHODS.has(req.method ?? '') ? req.method : undefined;

/** The response never finished: the connection or the response stream ended first. */
export const isAborted = (res: ServerResponse) => !res.writableFinished;

/** The status sent to the client. An aborted response has one only if its headers were sent. */
export function sentStatus(res: ServerResponse): number | undefined {
  // Before the headers are sent, `statusCode` is Node's default, not a response.
  if (isAborted(res) && !res.headersSent) {
    return undefined;
  }
  const { statusCode } = res;
  return Number.isInteger(statusCode) && statusCode >= 100 && statusCode <= 599
    ? statusCode
    : undefined;
}
