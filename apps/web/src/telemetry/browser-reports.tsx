'use client';

import { useReportWebVitals } from 'next/web-vitals';
import { useEffect, useRef, useState } from 'react';
import { routeOf } from './routes';

const VITALS = new Set(['LCP', 'INP', 'CLS']);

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
    route: routeOf(window.location.pathname),
    sent: new Set(),
  });

/** A new 16-hex-digit reference for a failure seen only by the browser. */
const newReference = () => crypto.randomUUID().replaceAll('-', '').slice(0, 16);

/** The error's `name` when it is an identifier: never its message, nor a name built from data. */
const classOf = (error: unknown) =>
  error instanceof Error && /^[A-Za-z_$][\w$]{0,63}$/.test(error.name)
    ? error.name
    : 'Error';

/**
 * Sends one report to Web's endpoint (WEB-51) with a route template, or nothing when no template
 * names the page. Delivery never delays the page, and a lost report is not resent.
 */
function send(report: Record<string, unknown>, route: string | undefined) {
  if (route === undefined) {
    return;
  }
  const body = new Blob([JSON.stringify({ ...report, route })], {
    type: 'application/json',
  });
  navigator.sendBeacon('/browser-reports', body);
}

function reportError(error: unknown, reference = newReference()) {
  send(
    { type: 'error', errorClass: classOf(error), reference },
    routeOf(window.location.pathname),
  );
}

function reportVital({ name, value }: { name: string; value: number }) {
  const load = thisPageLoad();
  if (VITALS.has(name) && load.sampled && !load.sent.has(name)) {
    load.sent.add(name);
    send({ type: 'vital', name, value }, load.route);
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

/**
 * The reference an error page shows (WEB-28): the digest of a failure on the server, which the
 * server recorded (WEB-43), or else a new reference, reported once with the error's class.
 */
export function useFailureReference(error: Error & { digest?: string }) {
  const [reference] = useState(() => error.digest ?? newReference());
  // Once per error page: a later render of the same page is the same failure.
  const reportedRef = useRef(false);
  useEffect(() => {
    if (error.digest === undefined && !reportedRef.current) {
      reportedRef.current = true;
      reportError(error, reference);
    }
  }, [error, reference]);
  return reference;
}
