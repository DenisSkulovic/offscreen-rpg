# WEB-CONF-03 | Browsers report Web Vitals and errors, and Web records them safely

**Type:** Change
**State:** Done, 2026-12-11.
**Parent:** [Component requirements](../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation): "continue", after WEB-CONF-02.

## Outcome

Web meets WEB-51 to WEB-54, and WEB-28 for failures in the browser, of [its set](../../../../apps/web/REQUIREMENTS.md): every page reports its largest contentful paint, interaction to next paint, cumulative layout shift and unhandled errors with only a route template and a value or an error class and reference; a browser failure's error page shows the reference its report records; Web accepts only schema-exact, small, rate-limited reports and turns each into one observation or one record. The development Collector admits them and the Overview shows the vitals at p75 by route (OBG-30, OBG-31, browser part).

## Requirements

- **Kind of change:** maintenance against the baseline (WEB-28, WEB-51 to WEB-54, WEB-47, OBG-30, OBG-31). The Policy line places the report limits beside the endpoint and the vitals sampling rate beside the browser code, as it asks: decision D1 of WEB-REQ-01 made reports sampled; the rate starts at 1 while traffic is small, and errors are not sampled (the usual split: errors are rare and each matters). WEB-51 now states what a page load is for its vitals (the landing route, once each), which it left open.
- **Repaired on the way:** the development group's set had OBG-30 to OBG-32 twice (the release instance statements from INFRA-REQ-01 collided with Web's and the Worker's); the release ones are renumbered OBG-33 to OBG-36 with their two references.
- **Out of scope:** WEB-56 (a seven-day demonstration on real use), WEB-50 (after AN-54).

## Design

- **Browser:** a client component in the root layout reports through Next's `useReportWebVitals` (only LCP, INP and CLS) and listens for `error` and `unhandledrejection` on `window`. The route template is `routeOf(location.pathname)`; a page with no template reports nothing. Each report is one `navigator.sendBeacon` to `/browser-reports` with a JSON body: delivery never delays the page and is not retried. The error class is the error's `name` when it is an identifier, otherwise `Error`; never its message.
- **Reference for browser failures:** the error pages show the digest for a server failure (recorded by the server, WEB-43) and otherwise a reference made in the browser, reported once with the error's class.
- **Endpoint:** `app/browser-reports/route.ts` (POST only) over `src/server/browser-reports.ts`: `application/json`, at most 4 KiB read, a strict zod schema whose route must be a template, then a one-second window of 50 reports per process (`429` beyond). Vitals become `offscreen.web.vitals.*` histograms by `http.route` (seconds; CLS unitless); errors become one `browser error` log record with route, class and reference.
- **Collector and Overview:** admit the three histograms and the record for `game-web`; Overview panels with p75 by route.

## Plan

1. Unit specification tests for WEB-52 to WEB-54 (handler) and WEB-51, WEB-28 (browser component, error pages); see them fail; build.
2. Built-server case: a real page in Chromium reports a vital and an error that arrive decoded at the fake receiver.
3. Collector admission and Overview panels; OBG-30/31 cases.

## Review

One independent code review of be60171f4: REVISE; focused confirmation of the correction 8be5fa71e: ACCEPT. Fixed in the correction commit:

- **H1:** the vitals histograms used the SDK's default buckets (milliseconds-scale, 0 to 10 000), so every value in seconds fell in the first bucket and a p75 read about 3.75 whatever was sent. Each vital now has bucket edges in its recorded unit around the "good" and "poor" thresholds (`VITAL_BOUNDARIES`), tested.
- **H2:** sampling, which D1 decided, had been dropped; restored as `VITALS_SAMPLE_RATE` (above).
- **M1:** vitals were attributed to the route current at sending time, after any client navigation; they now belong to the landing route, errors to the route where they happen.
- **M2:** under `next dev` Strict Mode Next registers the web-vitals observers twice; each vital is now sent once per document.
- Transition: the last stale release-statement reference in the INFRA-REQ-01 record is renumbered.

Recorded, not fixed:

- **L1:** a failure in the browser on a path no template names (a 404 page's own error) shows a reference that is never reported; the endpoint accepts templates only, by WEB-47.
- **L2:** `errorClass` accepts any identifier a client chooses (up to 64 characters); it is client-supplied data in a record that is labelled as such, and the rate limit bounds it.
- **Later CLS and INP reports dropped:** web-vitals reports CLS and INP again, larger, when a hidden tab returns and hides again, or after a back-forward cache restore; the first report of each page load is kept, so long-lived tabs read low. Recording each update would count one page load several times; a delta or per-id scheme is the next step if it matters.
- Not proved by a test: that `app/browser-reports/route.ts` passes `VITAL_BOUNDARIES` to the SDK (direct wiring; a Prometheus `le` check in the OBG-30 case would close it).
- `sendBeacon` with an `application/json` Blob is demonstrated in Chromium only (the built-server case); other browsers NOT RUN.

## Handoff

- **Built:** WEB-28 (failures in the browser), WEB-51 to WEB-54; OBG-30 and OBG-31 complete. Policy values placed.
- **Verification:** Web vitest 172 PASS; Web `test:server` 16/16 PASS (a Chromium page's LCP and error decoded at the OTLP receiver); development group integration 18 PASS, 1 todo (the Worker's OBG-32), the two new cases seen failing first; typecheck, check:structure PASS. The e2e journeys, other browsers and a live Grafana look NOT RUN; WEB-56 needs seven days of real use.
- **Next for Web:** the release chart (WEB-36, pre-stop delay, trace-header stripping), WEB-50 after AN-54, the inherited lint in files these issues did not touch, and M2 of WEB-CONF-02 with the API.
