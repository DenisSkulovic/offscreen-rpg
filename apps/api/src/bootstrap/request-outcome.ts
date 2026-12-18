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
    '/api/collections',
    '/api/collections/:collectionId/editions/:edition/documents',
    '/api/collections/:collectionId/editions/:edition/documents/:documentId',
    '/api/dev/capabilities',
    '/api/dev/stories/:storyId/events',
    '/api/dev/stories/:storyId/workbench',
    '/api/dev/stories/:storyId/attempts/:attemptId/events',
    '/api/storyteller/profiles',
    '/api/creative-settings/options',
    '/api/starter/templates',
    '/api/starter/experiences',
    '/api/stories/home',
    '/api/stories',
    '/api/stories/:storyId/archive',
    '/api/stories/:storyId/archive/:publicationId/documents/:documentId',
    '/api/stories/:storyId/archive/:publicationId/documents/:documentId/history',
    '/api/stories/launches/:launchId',
    '/api/stories/:storyId',
    '/api/stories/:storyId/operations/:operationId',
    '/api/stories/:storyId/publications',
    '/api/stories/:storyId/publications/:sequence',
    '/api/stories/:storyId/events',
  ]),
  POST: new Set([
    '/api/auth/sign-in/social',
    '/api/auth/sign-out',
    '/api/stories/launch-quotes',
    '/api/stories/:storyId/quotes',
  ]),
  PUT: new Set([
    '/api/admin/accounts/:userId/usage/allowance/:commandId',
    '/api/stories/launches/:launchId',
    '/api/stories/:storyId/decisions/:operationId',
    '/api/stories/:storyId/opening-start/:operationId',
    '/api/stories/:storyId/retries/:operationId',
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
