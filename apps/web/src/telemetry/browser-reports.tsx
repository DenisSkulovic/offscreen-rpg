'use client';

import { useReportWebVitals } from 'next/web-vitals';
import { useEffect } from 'react';
import { findRouteTemplate } from './routes';
import { reportError, sendReport } from './send-report';
import { VITAL_NAMES } from './vitals';

const VITALS = new Set<string>(VITAL_NAMES);

/**
 * Policy: the share of page loads that report their Web Vitals (WEB-51). Every load while traffic
 * is small; the endpoint's rate limit bounds the load either way. Errors are not sampled.
 */
export const VITALS_SAMPLE_RATE = 1;

/**
 * This document's page load, decided once: whether it reports vitals, the route it loaded at (its
 * vitals belong to it, as in the Chrome UX Report, through any client navigation), and the vitals
 * already sent (a development Strict Mode registers Next's observers twice).
 */
let pageLoad:
  | { sampled: boolean; route: string | undefined; sent: Set<string> }
  | undefined;
const thisPageLoad = () =>
  (pageLoad ??= {
    sampled: Math.random() < VITALS_SAMPLE_RATE,
    route: findRouteTemplate(window.location.pathname),
    sent: new Set(),
  });

function reportVital({ name, value }: { name: string; value: number }) {
  const load = thisPageLoad();
  if (VITALS.has(name) && load.sampled && !load.sent.has(name)) {
    load.sent.add(name);
    sendReport({ type: 'vital', name, value }, load.route);
  }
}

/** Reports the page's Core Web Vitals and unhandled errors (WEB-51). Renders nothing. */
export function BrowserReports() {
  useReportWebVitals(reportVital);
  useEffect(() => {
    // The route the page loaded at, before any client navigation.
    thisPageLoad();
    const onError = (event: ErrorEvent) => {
      reportError(event.error);
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      reportError(event.reason);
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);
  return null;
}
