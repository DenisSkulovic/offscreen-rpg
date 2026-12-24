import { reportError } from './send-report';

/** Reports every unhandled error and rejection of this document from now on (WEB-51). */
export function reportUnhandledErrors() {
  window.addEventListener('error', (event) => {
    reportError(event.error);
  });
  window.addEventListener('unhandledrejection', (event) => {
    reportError(event.reason);
  });
}
