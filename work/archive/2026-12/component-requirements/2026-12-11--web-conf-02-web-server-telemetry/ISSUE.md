# WEB-CONF-02 | Web's server telemetry is recorded, safe and admitted

**Type:** Change
**State:** Done, 2026-12-11.
**Parent:** [Component requirements](../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation): "proceed", after WEB-CONF-01.

## Outcome

Web meets WEB-40 to WEB-43, WEB-47 and WEB-55 of [its set](../../../../apps/web/REQUIREMENTS.md): each request is one duration, one trace into the API and, when it fails, one record whose reference is the one the error page shows, with nothing but templates, methods, statuses, outcomes, error names, references and trace ids. The observability package gains what that needs (OBS-34, OBS-35), and the development Collector admits it and the Overview shows it (OBG-30, OBG-31, server part).

## Requirements

- **Kind of change:** requirements change in the observability package (new OBS-34, OBS-35: attribute allowlist on export; `fetch` client spans with trace context); maintenance against the baseline in Web (WEB-40 to WEB-43, WEB-47, WEB-55) and the development group (OBG-30, OBG-31).
- **Out of scope:** browser reports (WEB-51 to WEB-54, WEB-28 for failures in the browser, the Web Vitals part of OBG-30 and OBG-31): WEB-CONF-03. The release Collector's admission of `game-web` traces belongs to the release observability stack.

## Design

- **Request telemetry is Web's own,** as the API's is: Next offers no hook around a whole request, so `src/server/request-telemetry.ts` subscribes to Node's `http.server.request.start` channel, starts the request's server span from the root context (a browser's trace context is never joined) and runs the server's `request` listeners in that context, so Next's spans and the `fetch` spans are its children. The duration, outcome and failure record come from the response's `finish`/`close`, as in the API. The route template comes from `src/telemetry/routes.ts`, tested against the app directory.
- **Reference:** Next's `onRequestError` puts the error's `name` (production builds minify class names) and its digest into the request's context; the failure record carries both, and the error page shows the same digest.
- **Next's spans are kept,** reduced to an attribute allowlist by the package (they carry `http.target`, exceptions and other URLs); Next's own fetch spans are switched off (`NEXT_OTEL_FETCH_DISABLED`) and the OpenTelemetry `undici` instrumentation makes the API call's client span and injects its context. Its own metric is dropped: it names the peer. The proxy's span is left out: Next always starts it from the browser's headers.
- **Bundled instrumentation:** Next's Turbopack bundles the observability package (a workspace package cannot be made external), and the bundled `fetch` instrumentation looked its tracer up through an API copy whose proxy was never connected: it recorded nothing and injected the render span's context. The package now binds its instrumentations to the registered provider after start. The development `/api` forwarding is not observed by Web; the API observes itself.
- **One API copy:** the observability package and Web use `@opentelemetry/api` 1.10.0, the version Next resolves; a 1.10 consumer refuses a global registered by 1.9, which left Next's spans off.

## Plan

1. OBS-34, OBS-35 and their failing tests; build them.
2. Web: built-server telemetry suite against a fake OTLP receiver; route table; WEB-55 forwarding; build it.
3. Collector admission and Overview panels; OBG-30/31 cases, seen failing against the old admission.

## Review

One independent code review of aecdc98ce: ACCEPT WITH FIXES; focused confirmation of the correction 3df645ead: ACCEPT. Fixed in the correction commit: H1 (the telemetry cases searched raw bytes and could not prove the trace structure; they now decode OTLP and assert parentage, the client span the API saw, the record's trace, counts by route and status, and the absent error message; this exposed the unrecorded `fetch` spans above), M1 (forwarded `/api` observed as Web requests), L1 (any path with an extension treated as an asset), L3 (OBS-34 overclaimed; links are now dropped and the dropped counts reported), L4 (prefetch-headed `/api` requests skipped the trace-header removal).

Recorded, not fixed here:

- **M2, two owners of the HTTP request telemetry shape.** Web and the API each record `http.server.request.duration` and the `offscreen.http` span with the same keys; the API marks only completed 5xx spans as errors, Web also aborted and errored ones. Move the recording into `@offscreen/observability` with each host keeping its hook and route table, in the API's conformance (API-CONF-01 is in progress in its own worktree).
- **L2:** Next also writes `http.route` on Web's span; for `/dev/stories/[storyId]` in a production build (a 404) the span says `/_not-found` while the metric names the template.
- **L5:** the workspace mixes `@opentelemetry/api` 1.9.1 (API, Models) and 1.10.0; compatible while only the observability package registers globals. One version for the workspace is a tooling change.

## Handoff

- **Built:** WEB-40 to WEB-43, WEB-47 (server diagnostics), WEB-55; OBS-34, OBS-35; OBG-30 and OBG-31 apart from Web Vitals and browser errors.
- **Verification:** Web `test:server` 15/15 PASS (telemetry cases decode the OTLP export); Web vitest 144 PASS, 5 todo; observability unit 31/31 PASS; development group integration 16 PASS, 3 todo, OBG-30 seen failing against the old admission; `next dev` clean. The e2e journeys and a live Grafana look were NOT RUN.
- **Next:** WEB-CONF-03 (browser reports, WEB-28 for browser failures, the rest of OBG-30/31); M2 with the API's conformance.
