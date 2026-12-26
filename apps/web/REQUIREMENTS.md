# Web application requirements

Component requirements of `@offscreen/web` (`apps/web`), ID prefix `WEB`. **Owns:** what the Next.js host guarantees as the browser's entry point: which pages it serves and how each one is composed, how it resolves the session before anything private renders, its response headers and caching, its error pages, its configuration, health, shutdown and server-side diagnostics. **Does not own:** what any screen shows or does (the [web packages](../../docs/architecture/building-blocks.md#web-packages) and the [product pages](../../docs/product/README.md) they realize); the session itself and the sign-in flow ([Authn](../../packages/platform/authn/REQUIREMENTS.md), [authn-web](../../packages/web/authn/README.md)); the HTTP transport its packages use ([web-http](../../packages/web/http/REQUIREMENTS.md)); the API's routes ([API](../api/README.md)); TLS, `/api` routing and compression in release (the release gateway). That Web holds no database, authentication or storage credentials is a [system requirement](../../docs/system/security-boundaries.md#secrets-and-credentials). The source map, development notes and known gaps are in the [README](README.md).

## Purpose

Serve the participant and operator interfaces to the browser: a conventional Next.js App Router host that mounts screens from the web package family, resolves the session on the server for every private page, and reports its own health and diagnostics. It is not a second backend: the browser reads and changes product data only through the API. Consumers: participants' and operators' browsers, the release orchestrator (probes and termination signals), the development launcher, and [authn-web](../../packages/web/authn/README.md), which sends the browser back to the sign-in page after a failed sign-in.

## Required behavior

**Composition.** Constrained by the [`apps/web` architecture law](../../.agents/rules/architecture-boundaries.md#appsweb--a-conventional-nextjs-foundation) and [applications are composition roots](../../docs/architecture/solution-strategy.md#p1-applications-are-composition-roots).

- **WEB-1** Every route renders a screen from the web package that owns it. A route file holds only its URL parameters, rendering policy, metadata, session check, the owning package's initial read and the composition of screens, and no product rule, data access or feature state. (inspection)
- **WEB-2** Web serves only pages, its static assets, the health probes and the browser report endpoint (WEB-52): it has no Server Action and no route handler that reads or changes product data.
- **WEB-3** A request for a path that matches no route answers `404` with the not-found page, which links to the home page.

**Configuration.** Constrained by [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials) and [artifacts are identified by content](../../docs/system/compatibility-and-delivery.md#rollout).

- **WEB-4** The production server reads its configuration from the process environment when it starts. The built artifact holds no environment-specific value or credential, so one artifact runs unchanged in every environment. (inspection)
- **WEB-5** No configuration value reaches browser code: Web declares no `NEXT_PUBLIC_` variable and no build-time `env` value.
- **WEB-6** The API origin is valid only as the release service origin, or, under the development server, as `https://127.0.0.1:<port>` with an explicit port from 1024 to 65535 and nothing else. Every other value is invalid.
- **WEB-7** If a required setting is missing or invalid, the production server exits with a nonzero status before it serves a request, after one log record that names each invalid setting and never its value.
- **WEB-8** If the API origin is invalid, the development server refuses to start.
- **WEB-9** The development server reads configuration only from the checkout's Web role file: the launcher refuses to start Web while an application-local dotenv file that Next would load exists. (inspection)

**Session.** Constrained by [authentication](../../docs/system/identity-and-access.md#authentication) and [access is checked where data is read](../../.agents/rules/stack-web.md#route-files-appswebapp).

- **WEB-10** Before a private page reads or renders anything private, it resolves the session by sending the request's cookie header, and no other request header, to the API's current-user read, without caching and without following a redirect.
- **WEB-11** When the API answers `401`, the private page redirects to the sign-in page and renders nothing private.
- **WEB-57** That redirect names the page the person asked for, its path and query, as the sign-in return destination, so signing in returns them there ([signing in](../../docs/product/experience/first-contact.md#signing-in), [AW-5](../../packages/web/authn/REQUIREMENTS.md)). The path and query are the ones the browser asked for, whether by a document load or a client-side navigation, without the framework's own request parameters.
- **WEB-12** If the session cannot be resolved (an invalid API origin, a network failure, the deadline, a redirect, any status other than `200` or `401`, or a body that fails the current-user schema), the page renders nothing private and shows the error page. It does not redirect to sign-in and does not retry.
- **WEB-13** A resolved session is shared only within the request that resolved it.
- **WEB-14** Every private page binds its screen to the session identity from its own session read, so that a screen reached by client-side navigation under a changed session stops showing private content ([the browser never acts under a different session](../../docs/system/identity-and-access.md#authentication)).
- **WEB-58** When the request's session resolves to a signed-in person, the sign-in page renders nothing and redirects to its return destination if authn-web accepts it ([AW-5](../../packages/web/authn/REQUIREMENTS.md)), otherwise to the home page. When the API answers `401`, or the session cannot be resolved, it renders the sign-in screen: an identity outage never locks out a visitor who wants to sign in.
- **WEB-59** The public landing page offers the home page as its entrance when the request's session resolves to a signed-in person, and sign-in otherwise, including when the session cannot be resolved; it never redirects ([landing](../../docs/product/experience/first-contact.md#landing)).
- **WEB-65** The answer to a document request for a private page states its access in the HTTP status, before any part of a page is sent: `307` for a signed-out visitor (WEB-11), `500` when the session cannot be resolved (WEB-12) and `404` for a refused operator (WEB-17).
- **WEB-15** The sign-in page shows its sign-in failure notice only when the `error` query value is exactly `signin`, the value authn-web's sign-in sends the browser back with after a failed sign-in.

**Navigation.** Constrained by [getting around](../../docs/product/experience/getting-around.md) and the [WAI-ARIA landmarks](https://www.w3.org/WAI/ARIA/apg/practices/landmark-regions/).

- **WEB-60** Every page under the signed-in participant area renders, before its screen's main region, one `header` holding a `nav` named Primary with the links Storyhand and Home to `/home`, My stories to `/stories`, New story to `/stories/new` and Account to `/account`. It holds no personal data, because a layout outlives a change of session (WEB-14), and no link to the operator area (WEB-17). Its links wrap rather than hide at 320 CSS pixels and have a touch target of at least 44 by 44 CSS pixels.
- **WEB-61** The header marks its link for the current page with `aria-current="page"`, and the link of the section the page lies in with `aria-current="true"`: My stories for `/stories` and every page below it except `/stories/new`, Account for `/account` and every page below it. No other link is marked.
- **WEB-72** A link of the header asks before it leaves a page that would lose something ([DS-56](../../packages/web/design-system/REQUIREMENTS.md#required-behavior)); declining stays on the page. The link to the page the participant is on leaves nothing, and does not ask.
- **WEB-66** A client-side navigation to a page under a layout with a header shows a loading page below that header at once, until the server answers. The loading page has one main region and one level-one heading, and holds nothing private.
- **WEB-67** The first control of every layout with a header is a "Skip to content" link, shown when it has the focus. After it, Tab goes to the first control of the page's main region, in every state of the page. Nothing around a page takes the focus from a click: Tab after a click on text goes to the next control after that text.

**Operator area.** Constrained by [operator and developer access](../../docs/system/identity-and-access.md#operator-and-developer-access) and [authority comes from grants](../../docs/product/policies/operator-authority.md#authority-comes-from-grants).

- **WEB-16** An operator page renders operator content only after the API has admitted the session to the operator area, and each operator page checks admission itself.
- **WEB-17** When the API denies admission ([ADW-1](../../packages/web/admin/REQUIREMENTS.md)), the operator page answers not found, so the area's existence is not disclosed.
- **WEB-18** When admission cannot be checked, the operator page shows only the unavailable state, with no operator content.

**Development-only capabilities.** Constrained by [development and release separation](../../docs/system/security-boundaries.md#development-and-release-separation).

- **WEB-19** Developer inspection routes and panels exist only under the development server with the inspection opt-in set to exactly `1`. With any other value, and in every build, they are absent.
- **WEB-20** A release build contains neither the inspection route nor the panel code. (inspection)
- **WEB-62** The workbench page under `/dev/stories` answers not found, before it mounts its screen or anything reads inspection data, unless the server capability check grants inspection ([SWB-1](../../packages/web/story-workbench/REQUIREMENTS.md)).
- **WEB-21** With the panels on, the story and launch pages show the same player screens as without them, with the panels around them.
- **WEB-22** Under the development server only, Web forwards `/api` and every path below it, and no other path, to the configured loopback API. In every other phase it forwards nothing.
- **WEB-23** The development forwarding verifies the API's certificate against the checkout's own API certificate, trusting no other authority and disabling no check, before it sends a cookie or a body; a foreign listener on the API's address, including after the API is replaced, receives no cookie. (demonstration)
- **WEB-55** The development forwarding removes the `traceparent`, `tracestate` and `baggage` headers from each browser request it forwards, so only Web's own server sets trace context on a request to the API.

**Response headers.** Constrained by [trust boundaries](../../docs/system/security-boundaries.md#trust-boundaries), and by the OWASP Secure Headers and Content Security Policy guidance and the [Next.js Content Security Policy guide](https://nextjs.org/docs/app/guides/content-security-policy).

- **WEB-24** Every response outside `/api` carries `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`, and forbids framing by any origin (`X-Frame-Options: DENY` and `frame-ancestors 'none'`). It also carries `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Resource-Policy: same-origin`, so a page of another origin holds no reference to Web's window and loads none of its files. No flow of Web uses a popup or serves a file to another origin.
- **WEB-25** Every page carries a Content Security Policy that runs a script only when it bears the response's own nonce (with `strict-dynamic`), loads style sheets, images and fonts and opens connections only to Web's own origin, and forbids plugins and a foreign base URL. Inline styles are allowed, because the style attributes positioned components set cannot carry a nonce.
- **WEB-26** Every response outside `/api` carries a `Permissions-Policy` that disables the camera, microphone, geolocation and payment features.
- **WEB-27** No response carries `X-Powered-By`.
- **WEB-64** Web serves no image optimizer: `/_next/image` answers 404 like any address without a page (WEB-25, WEB-40), because no page uses it and it would process image bytes on request.
- **WEB-63** A build contains source maps for browser code only when it is made to measure the end-to-end tests' coverage (`E2E_COVERAGE=1`); every other build, a released one included, has none.

**Errors.** Constrained by [sanitized errors](../../docs/system/security-boundaries.md#trust-boundaries).

- **WEB-28** When a page fails with an unexpected error, the person sees the error page with a retry action and nothing from the error's message, stack or input. For a failure while rendering on the server, the page shows the error's reference; for a failure in the browser, the reference its browser report records (WEB-54).
- **WEB-29** When the root layout itself fails, the person still sees an error page with a retry action.
- **WEB-30** The retry action reads the failed segment from the server again and renders the new answer, once per activation, so the page recovers when the failed read does.
- **WEB-68** When a page under a layout with a header fails, that header stays and the error page takes the place of the page only, also in the answer to a document request whose header was already sent. That answer keeps its status `200`; WEB-30, WEB-42 and WEB-43 hold for it.
- **WEB-69** A tab opened before a release loads the next page it navigates to as a whole document of the new release, instead of combining two builds.

**Document.** Constrained by [personal settings](../../docs/product/experience/settings.md#required-behavior), [accessibility](../../docs/product/policies/accessibility.md#required-behavior) (WCAG 2.2 AA) and [what Storyhand is](../../docs/product/foundations/vision.md#what-storyhand-is).

- **WEB-31** The root document declares its language as English.
- **WEB-32** Every page has a title that names the page and the product, Storyhand, so that browser tabs and the announcement of a client-side navigation identify the page (WCAG 2.4.2). A title holds nothing private: no name, story title or identifier.
- **WEB-70** Every page under the signed-in participant area and the operator area asks search engines not to index it.
- **WEB-33** The viewport never disables zooming.

- **WEB-50** The server HTML of every page carries the signed-in person's display settings ([AN-54](../../packages/platform/authn/REQUIREMENTS.md)) as the design system's [root settings](../../packages/web/design-system/README.md#display-settings-interface) (DS-8), so the first paint already uses them ([settings](../../docs/product/experience/settings.md#required-behavior)). A page without a signed-in person, and a setting the person has not chosen, carry none, and the browser's own preferences apply. (not built)

**Health.** Constrained by [health](../../docs/system/observability-and-operability.md#health).

- **WEB-34** `GET /healthz/live` answers `200` from the process alone, without consulting any setting or other service, and is never cached.
- **WEB-35** `GET /healthz/ready` answers `200` while the server accepts requests. It calls no other service, consults no setting and is never cached. Once shutdown begins the server accepts no connection, so the probe fails.
- **WEB-36** The release gateway does not route the health probes from outside the cluster. (inspection) (not built)

**Shutdown.** Constrained by [old and new versions coexist](../../docs/system/compatibility-and-delivery.md#rollout) and Kubernetes pod termination (`SIGTERM`, endpoint removal, `terminationGracePeriodSeconds`, `SIGKILL`). Taking a pod out of routing before it receives `SIGTERM` is the [release chart's (WL-16)](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior).

- **WEB-37** When the server receives `SIGTERM` or `SIGINT`, it stops accepting connections, completes the requests already admitted and exits.
- **WEB-38** If an unhandled rejection or an uncaught exception reaches the production server process, it writes one log record with the error's class and without its message or stack, and exits with a nonzero status; the orchestrator restarts it.

**Diagnostics.** Constrained by [telemetry](../../docs/system/observability-and-operability.md#telemetry); the provider is the [observability package](../../packages/foundation/observability/REQUIREMENTS.md), and the content rules are [no private content in ordinary telemetry](../../docs/system/privacy-and-data-lifecycle.md#invariants).

- **WEB-39** The server enrolls in the common telemetry as `game-web`, with export off unless it is enabled.
- **WEB-73** The server reads its telemetry settings through `readTelemetryConfig` ([Observability](../../packages/foundation/observability/REQUIREMENTS.md#configuration-reading)). (inspection)
- **WEB-74** The server's loggers write from the level that `LOG_LEVEL` names. (not built)
- **WEB-40** Each request for a page or a route handler records one duration observation with its method, route template, status, and whether it completed or was aborted. Static assets are not observed.
- **WEB-41** Each server-side request is one trace: a server span named by its route template, with a child span for each API call made while serving it, and that call carries the trace context to the API.
- **WEB-42** Each failed server-side request (an unexpected error, a status of `500` or above, or an abort) writes one log record with the route template, the status or abort, the error's class, its reference and the trace identifier.
- **WEB-43** The reference the error page shows (WEB-28) is the reference recorded for that failure (WEB-42), so a reference a person quotes finds its record.

**Browser diagnostics.** Constrained by [telemetry](../../docs/system/observability-and-operability.md#telemetry) and [no private content in ordinary telemetry](../../docs/system/privacy-and-data-lifecycle.md#invariants); the metrics are the [Core Web Vitals](https://web.dev/articles/vitals).

- **WEB-51** Each page reports from the browser its largest contentful paint, interaction to next paint and cumulative layout shift, and each unhandled error, with the route template and only the metric's value or the error's class and reference. A page load inside the sampling rate reports its vitals, once each, under the route it loaded at (client navigation does not start a new page load, as in the Chrome UX Report); every unhandled error is reported, under the route where it happened, from the moment Web's own script starts, before the page is interactive.
- **WEB-52** Web accepts a browser report only at its report endpoint, as a JSON body within the size limit that matches the report schema exactly. Anything else is refused with a `4xx` status and records nothing.
- **WEB-54** Each accepted report becomes one observation of its metric, by route template, or, for an error, one log record with the route template, the error's class and its reference.

## Files

The host is Next's own files and exactly these files of its `src/` ([what this section is](../../.agents/rules/service-structure.md#the-file-list), [the kinds of a frontend file](../../.agents/rules/stack-web.md#web-package-shape)). Next names its own files, in `app/` and in the root: the route files, `proxy.ts`, `instrumentation.ts` with `instrumentation-node.ts`, `instrumentation-client.ts`, and `next.config.ts`; the [README](README.md#layout) says what each does.

| Folder        | Holds                                                                       | May import from         |
| ------------- | --------------------------------------------------------------------------- | ----------------------- |
| `config/`     | Where the API is                                                            | none                    |
| `navigation/` | The header of the signed-in participant area, and the way past a header     | none                    |
| `server/`     | What the server does for a request, or records about it                     | `config/`, `telemetry/` |
| `story-host/` | What the story and launch pages show, with and without the developer panels | none                    |
| `telemetry/`  | The route templates, and what the browser reports                           | none                    |

| File                                 | Its job                                                                                                                                                                     | Must not hold                                                                                                                       |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `config/api-internal-url.ts`         | Which API origins are valid, in a deployment and under the development server (WEB-6).                                                                                      | Reading the environment, or what an invalid origin leads to (`server/session.ts`, `server/api-request.ts` and Next's own files)     |
| `navigation/current.ts`              | Whether the current page is a place of the header or lies in it, with the pages below a section that are places of their own (WEB-61).                                      | The header's places and their labels (`navigation/participant-header.tsx`)                                                          |
| `navigation/header-link.tsx`         | A link of the header: its 44 px touch target and its look when it is current (WEB-60).                                                                                      | Which link is current, or a question before leaving (`navigation/place-link.tsx`, `navigation/participant-header.tsx`)              |
| `navigation/participant-header.tsx`  | The one header of the participant area, with its places (WEB-60, WEB-72).                                                                                                   | Marking the current page (`navigation/place-link.tsx`), or anything personal                                                        |
| `navigation/place-link.tsx`          | One header link, marked from the browser's current path, which asks before it leaves (WEB-61, WEB-72).                                                                      | The rule that decides the mark (`navigation/current.ts`)                                                                            |
| `navigation/skip-link.tsx`           | The link past a header to the content of the page (WEB-67).                                                                                                                 | The header itself (`navigation/participant-header.tsx`, admin-web) or the place it leads to (the layouts in `app/`)                 |
| `server/api-request.ts`              | The API origin and the cookie a package's server loader needs for this request (WEB-1, WEB-6).                                                                              | Reading the session (`server/session.ts`)                                                                                           |
| `server/browser-reports.ts`          | The report endpoint's handler: its size and rate limits, the report schema, and what an accepted report becomes, with the buckets of each vital (WEB-52 to WEB-54, WEB-56). | The metrics and the log it writes to (`app/browser-reports/route.ts`), sending a report (`telemetry/send-report.ts`)                |
| `server/operator-entry.ts`           | Who may see a Control page: the signed-in user and what the API says of the operator, not found when refused, or nothing when it cannot be told.                            | The markup of a page (`app/(control)/`) or the session read (`server/session.ts`)                                                   |
| `server/request-telemetry.ts`        | One duration, one trace and, for a failure, one record of each request the server receives (WEB-40 to WEB-43, WEB-47).                                                      | Starting telemetry (`instrumentation-node.ts`), the route templates (`telemetry/routes.ts`)                                         |
| `server/requested-path.ts`           | The path and query the browser asked for, and the header that carries them to a page (WEB-57).                                                                              | Which destination sign-in accepts (authn-web)                                                                                       |
| `server/session.ts`                  | The session read, what each answer means, the redirect of a private page and the lenient read of a public one (WEB-10 to WEB-13, WEB-48, WEB-57 to WEB-59).                 | The rule for a valid API origin (`config/api-internal-url.ts`)                                                                      |
| `story-host/dev.tsx`                 | The player screens with the developer panels around them (WEB-19, WEB-21).                                                                                                  | When it replaces the ordinary host (`next.config.ts`)                                                                               |
| `story-host/ordinary.tsx`            | The player screens and nothing else, with the names and props both hosts export (WEB-20, WEB-21).                                                                           | Any trace of the panels (`story-host/dev.tsx`)                                                                                      |
| `telemetry/browser-reports.tsx`      | Reports the page load's vitals, sampled and once each (WEB-51).                                                                                                             | Unhandled errors (`telemetry/unhandled-errors.ts`), or how a report is sent (`telemetry/send-report.ts`)                            |
| `telemetry/routes.ts`                | Every route template telemetry may name, and the one that serves a path (WEB-40, WEB-47).                                                                                   | Routing (Next's `app/`)                                                                                                             |
| `telemetry/send-report.ts`           | One report sent as a beacon under a route template, with an error reduced to its class and a reference (WEB-51, WEB-47).                                                    | When something is reported (`telemetry/browser-reports.tsx`, `telemetry/unhandled-errors.ts`, `telemetry/use-failure-reference.ts`) |
| `telemetry/unhandled-errors.ts`      | Reports every unhandled error and rejection of the document from the moment it is called (WEB-51).                                                                          | When that is (`instrumentation-client.ts`), or what an error is reduced to (`telemetry/send-report.ts`)                             |
| `telemetry/vitals.ts`                | The names of the Web Vitals that are reported and accepted (WEB-51, WEB-52).                                                                                                | Their buckets (`server/browser-reports.ts`) or sampling (`telemetry/browser-reports.tsx`)                                           |
| `telemetry/use-failure-reference.ts` | The reference an error page shows: the server's, or a new one reported once (WEB-28, WEB-43).                                                                               | What the error page says (`app/error.tsx`, `app/global-error.tsx`)                                                                  |

## Invariants

- **WEB-44** A module that reads the cookie, the API origin or the environment is server-only, and no browser module imports it ([server code never reaches the browser](../../docs/system/security-boundaries.md#secrets-and-credentials)). (inspection)
- **WEB-45** Web keeps no state between requests except its build output and process telemetry, so any replica serves any request and a restart loses nothing. (inspection)
- **WEB-46** Web stores no rendered page, data or API response that carries private content between requests, and every response that carries private content forbids storage by any cache ([private responses are never stored in a shared cache](../../docs/system/privacy-and-data-lifecycle.md#what-a-response-carries)).
- **WEB-47** Web's diagnostics, including what it records from browser reports, carry route templates, methods, statuses, durations, error classes, references and trace identifiers only: never a URL, a path or query value, a header, a cookie, a user or story identifier, or an error's message or stack.

## Bounds

- **WEB-48** **Limit:** no API call Web makes while serving a request waits without a deadline. The session read is abandoned at its deadline and treated as unresolved (WEB-12).
- **WEB-49** **Limit:** shutdown completes within the shutdown deadline, which is shorter than the orchestrator's termination grace period. Requests still running at the deadline are abandoned and the process exits with a nonzero status.
- **WEB-53** **Limit:** the report endpoint records at most the report rate limit per process; a report beyond it is refused with `429` and records nothing.
- **WEB-56** **Objective:** at the 75th percentile of real-user reports per route template over seven days, largest contentful paint is at most 2.5 s, interaction to next paint at most 200 ms and cumulative layout shift at most 0.1, the Core Web Vitals "good" thresholds. (demonstration) (not built: nothing is measured)
- **WEB-71** **Limit:** the JavaScript a route loads first, compressed with gzip, is at most the limit of that route, and every route has one. It holds at most one copy of Zod. A page's weight is felt on a phone: it is downloaded over a slow network and run on a slow processor before the page answers a touch. Code loaded later, styles and images are not counted.
- **Policy:** the session read deadline: `REQUEST_TIMEOUT_MS` in [`src/server/session.ts`](src/server/session.ts). The report size limit (4 KiB) and report rate limit (50 per second per process): `REPORT_LIMIT_BYTES` and `REPORTS_PER_SECOND` in [`src/server/browser-reports.ts`](src/server/browser-reports.ts); the vitals sampling rate: `VITALS_SAMPLE_RATE` in [`src/telemetry/browser-reports.tsx`](src/telemetry/browser-reports.tsx) (1, every page load, while traffic is small; errors are not sampled). The JavaScript limits, 5 to 8 percent above the size measured when each was set: `LIMITS` in [`test/server/page-weight.integration.ts`](test/server/page-weight.integration.ts). The shutdown deadline: `SHUTDOWN_DEADLINE_MS` (20 s; with the release chart's 5 s pre-stop delay it stays under the 30 s grace period, which counts both) in [`instrumentation-node.ts`](instrumentation-node.ts).

## Best effort

Delivery of Web's diagnostics, as for every application ([telemetry best effort](../../docs/system/observability-and-operability.md#best-effort)): a collector that is absent, failing or refusing never changes what a page returns or delays startup. A browser sends its reports without delaying or changing the page, and a lost or refused report is not resent.

## Not required

- What each screen shows, its states, copy and per-screen accessibility: the web package that owns it ([web packages](../../docs/architecture/building-blocks.md#web-packages)).
- The public demonstration the [first contact](../../docs/product/experience/first-contact.md) describes: a screen no web package provides yet; Web mounts it at `/` when one exists.
- Sign-in, sign-out, the provider redirect and which return paths a sign-in may name: [authn-web](../../packages/web/authn/README.md) and [Authn](../../packages/platform/authn/REQUIREMENTS.md).
- Deadlines, cancellation and error decoding of the API calls a package's server loader makes: [web-http](../../packages/web/http/REQUIREMENTS.md).
- A `proxy.ts` access gate: each page checks its own session where it reads ([stack conventions](../../.agents/rules/stack-web.md#route-files-appswebapp)).
- Rate limiting of the API's routes: the API.
- TLS, `Strict-Transport-Security`, `/api` routing and compression in release: the release gateway.
- Offline use, a service worker and installation as an app.
- Languages other than English.

## Open questions

- **Defect:** the server reads and checks `LOG_LEVEL` and then ignores it, so its log stays at `info`, whatever an operator sets. The API and the Worker follow it. Decides: the tech lead, how. Waits: WEB-74.
