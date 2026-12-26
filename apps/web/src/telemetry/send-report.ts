import { findRouteTemplate } from './routes';

/** A new 16-hex-digit reference for a failure seen only by the browser. */
export const newReference = () =>
  crypto.randomUUID().replaceAll('-', '').slice(0, 16);

/** The error's `name` when it is an identifier: never its message, nor a name built from data. */
const toErrorClass = (error: unknown) =>
  error instanceof Error && /^[A-Za-z_$][\w$]{0,63}$/.test(error.name)
    ? error.name
    : 'Error';

/**
 * Sends one report to Web's endpoint (WEB-51, WEB-79) with a route template, or nothing when no template
 * names the page. Delivery never delays the page, and a lost report is not resent.
 */
export function sendReport(
  report: Record<string, unknown>,
  route: string | undefined,
) {
  if (route === undefined) {
    return;
  }
  const body = new Blob([JSON.stringify({ ...report, route })], {
    type: 'application/json',
  });
  navigator.sendBeacon('/browser-reports', body);
}

/** Reports an error under the route it happened on (WEB-51). */
export function reportError(error: unknown, reference = newReference()) {
  sendReport(
    { type: 'error', errorClass: toErrorClass(error), reference },
    findRouteTemplate(window.location.pathname),
  );
}
