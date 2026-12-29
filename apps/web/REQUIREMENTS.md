# apps/web requirements

- **ID prefix:** `WEB`
- **Kind:** app
- **Owns:** what the Next.js application guarantees around the screens: which addresses exist and who may open them, the header and the pages of waiting, failure and a missing address, what protects the browser, a person's display settings on every page, and the server's settings, start, health, stop and telemetry.
- **Does not own:** what a screen shows or does (the [web packages](../../docs/architecture/building-blocks.md#web-packages)), sessions ([Authn](../../packages/platform/authn/REQUIREMENTS.md)), signing in and out and the scope of a session ([authn-web](../../packages/web/authn/REQUIREMENTS.md)), how web code asks the API ([web-http](../../packages/web/http/REQUIREMENTS.md)), the routes under `/api` ([API](../api/REQUIREMENTS.md)), database, authentication and storage credentials, which Web [never holds](../../docs/system/security-boundaries.md#secrets-and-credentials), encryption and routing in a release ([the release chart](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md)).

## Purpose

Serve the pages of participants and operators to the browser: a conventional Next.js application that puts the screens of the web packages at their addresses and asks the API who is signed in.
It is not a second backend: the browser reads and changes product data only through the API.
Consumers: the browsers of visitors, participants and operators, the web packages whose screens it shows, the release orchestrator (health and stopping) and the development launcher.

## Promises

- **WEB-P1** **Signing in is a gate, not a place.** A page that needs an account sends a visitor to sign in, and from there back to the page they asked for. Whoever is signed in already goes straight through. The sign-in page says when an attempt has failed. The start page lets everybody in, and is still a placeholder for the living scene and the demonstration.
  For: [signing in](../../docs/product/experience/first-contact.md#signing-in), [landing](../../docs/product/experience/first-contact.md#landing), [authn-web](../../packages/web/authn/REQUIREMENTS.md) (AW-P1).
- **WEB-P2** **A private page is for one person.** It shows something only once the server has confirmed who is asking, and only to that person. If nobody can confirm it, the page says that something went wrong and shows nothing private. No copy stays behind for somebody else, and what keeps a person signed in goes only to our own servers.
  For: [authentication](../../docs/system/identity-and-access.md#authentication), [private responses](../../docs/system/privacy-and-data-lifecycle.md#what-a-response-carries), [who sees a story](../../docs/product/policies/privacy-and-data.md#who-sees-a-story), [authn-web](../../packages/web/authn/REQUIREMENTS.md) (AW-P3).
- **WEB-P3** **The operators' pages give nothing away.** Somebody signed in who is no operator gets the same answer there as at an address that does not exist. Whoever is not signed in is sent to sign in, as on every private page. When the right cannot be checked, the page says only that Control is unavailable. That Control exists is no secret, but the header for participants does not lead there.
  For: [operator access](../../docs/system/identity-and-access.md#operator-and-developer-access), [the operator area is not advertised](../../docs/product/experience/getting-around.md#invariants), [Admin screens](../../packages/web/admin/REQUIREMENTS.md) (ADW-P1).
- **WEB-P4** **Every main place is one step away.** Each page for participants has the same header. It leads to Home, My stories, New story and Account, shows where one is, and asks first where leaving would lose something. The page for a missing address does not lead a signed-in person Home yet.
  For: [getting around](../../docs/product/experience/getting-around.md#required-behavior), [landing](../../docs/product/experience/first-contact.md#landing), [Stories screens](../../packages/web/stories/REQUIREMENTS.md).
- **WEB-P5** **No dead ends.** A click in the signed-in pages is answered at once, no page waits without end for an answer, and pages are kept light. A page that fails says so and can be tried again, and a missing address is called that. A tab that was open before a new version came out goes on working. How quick the pages are for real people is not known yet.
  For: [responsiveness](../../docs/product/policies/responsiveness.md#required-behavior), [context of use](../../docs/product/foundations/stakeholders.md#context-of-use), [old and new versions coexist](../../docs/system/compatibility-and-delivery.md#rollout).
- **WEB-P6** **Everybody can use what surrounds a screen.** The header works by keyboard, with a screen reader and in a narrow window, and can be passed over. Every page has a name, says which language it is in and can be enlarged. The display settings that a person chose, such as light or dark, are not applied yet.
  For: [accessibility](../../docs/product/policies/accessibility.md#required-behavior), [getting around](../../docs/product/experience/getting-around.md#required-behavior), [personal settings](../../docs/product/experience/settings.md#personal-settings).
- **WEB-P7** **Strangers get no hold on a page.** Another website cannot show our pages inside its own, and code that somebody smuggles into a page does not run. Nobody can have the server work on images for them.
  For: [everything from outside is untrusted](../../docs/system/security-boundaries.md#trust-boundaries), the [OWASP Secure Headers Project](https://owasp.org/www-project-secure-headers/), [the session is never readable by page scripts](../../docs/system/identity-and-access.md#authentication).
- **WEB-P8** **Only what belongs there goes out.** What is released contains no password or key, no setting of the server reaches a browser, and an error page repeats nothing of the error itself. The application offers no second way to people's data. The tools with which developers look into a story exist only on a developer's machine, and only when switched on there.
  For: [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials), [development and release separation](../../docs/system/security-boundaries.md#development-and-release-separation), [the workbench](../../packages/web/story-workbench/REQUIREMENTS.md).
- **WEB-P9** **It starts right or not at all, and stops without cutting anybody off.** With a wrong setting the server does not start, and says which one. What was tested is what runs. It can run in several copies. When one is stopped, whoever it is serving still gets the page, unless that takes too long. A server that breaks ends, so that a new one takes its place.
  For: [health](../../docs/system/observability-and-operability.md#health), [rollout](../../docs/system/compatibility-and-delivery.md#rollout), [more processes carry more load](../../docs/system/performance-and-capacity.md#design-load), [ambient environment cannot inject configuration](../../docs/system/security-boundaries.md#secrets-and-credentials).
- **WEB-P10** **A failure can be found, without a word of anybody's story.** An operator sees how long each page took and what failed, also in people's browsers, and finds a failure by the reference that the person saw. Records name no person and hold no text. Recording never disturbs a page. One defect remains: the server also prints the words of an error.
  For: [telemetry](../../docs/system/observability-and-operability.md#telemetry), [no private content in ordinary telemetry](../../docs/system/privacy-and-data-lifecycle.md#invariants).
- **WEB-P11** **A page adds nothing to its screen.** A screen does the same wherever it is shown, also with the developers' panels around it, and finds Storyhand's server at the same address on a developer's machine as in a release.
  For: [applications are composition roots](../../docs/architecture/solution-strategy.md#p1-applications-are-composition-roots), [Library screens](../../packages/web/library/REQUIREMENTS.md) (LW-P8), [the workbench](../../packages/web/story-workbench/REQUIREMENTS.md).

## Interface

### Offers

Every address is listed in [`src/telemetry/routes.ts`](src/telemetry/routes.ts), which a test compares with the pages that exist; the [README](README.md#layout) names the screen of each.

| Name                                             | Kind      | Statements                                               |
| ------------------------------------------------ | --------- | -------------------------------------------------------- |
| `/`, the start page                              | page      | WEB-59                                                   |
| `/sign-in`                                       | page      | WEB-15, WEB-58                                           |
| `/home`, and all below `/stories` and `/account` | pages     | WEB-10 to WEB-12, WEB-14, WEB-57, WEB-60, WEB-65, WEB-70 |
| `/control` and all below it                      | pages     | WEB-14, WEB-16 to WEB-18, WEB-65, WEB-70                 |
| `/dev/stories/[storyId]`, in development only    | page      | WEB-19, WEB-20, WEB-62                                   |
| Any other address                                | page      | WEB-3, WEB-64, WEB-75                                    |
| `/healthz/live`, `/healthz/ready`                | probes    | WEB-34                                                   |
| `/browser-reports`                               | endpoint  | WEB-51 to WEB-54, WEB-79                                 |
| `/api` and all below it, in development only     | forwarder | WEB-22, WEB-23, WEB-55                                   |

### Errors

| Error                            | Means                                                               | What changed                            | Statements             |
| -------------------------------- | ------------------------------------------------------------------- | --------------------------------------- | ---------------------- |
| `307` to `/sign-in`              | Nobody is signed in                                                 | Nothing                                 | WEB-11, WEB-57, WEB-65 |
| `404`, the not-found page        | There is no such page, or this person may not know of it            | Nothing                                 | WEB-3, WEB-17, WEB-62  |
| The error page, with a reference | A page failed, or nobody could say who is signed in                 | Nothing: showing a page changes no data | WEB-12, WEB-28, WEB-68 |
| "Control is unavailable"         | Nobody could say just now whether this person is an operator        | Nothing                                 | WEB-18                 |
| `4xx` from `/browser-reports`    | The report has the wrong form or size, or there were too many       | Nothing is recorded                     | WEB-52, WEB-53         |
| A nonzero exit status            | A wrong setting, an unhandled failure, or a stop that took too long | The process has ended                   | WEB-7, WEB-38, WEB-49  |

### Configuration

| Setting                                                                                   | Required             | Checked by              | Statements            |
| ----------------------------------------------------------------------------------------- | -------------------- | ----------------------- | --------------------- |
| `API_INTERNAL_URL`                                                                        | Yes                  | `resolveApiInternalUrl` | WEB-6, WEB-7          |
| `OTEL_SDK_DISABLED`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `DEPLOYMENT_ENVIRONMENT`, `LOG_LEVEL` | No                   | `readTelemetryConfig`   | WEB-7, WEB-39, WEB-74 |
| `OFFSCREEN_DEV_WORKBENCH`                                                                 | No, development only | `next.config.ts`        | WEB-19                |
| `E2E_COVERAGE`                                                                            | No, build only       | `next.config.ts`        | WEB-63                |

## Required behavior

### Addresses

Constrained by the [`apps/web` architecture law](../../.agents/rules/architecture-boundaries.md#appsweb--a-conventional-nextjs-foundation).

- **WEB-1** Every page shows a screen of the web package that owns it, except the loading, error and not-found pages and, for now, the start page.
  A route file holds only URL parameters, rendering policy, metadata, the session check, the package's first read and the arrangement of screens: no product rule, data access or feature state. (inspection) (for WEB-P11)
- **WEB-2** Web serves only pages, its static files, the health probes and the report endpoint (WEB-52): it has no Server Action and no route handler that reads or changes product data.
  Without it, a second place beside the API would decide who may read or change what. (for WEB-P8)
- **WEB-64** Web serves no image optimizer: `/_next/image` answers `404` like any address without a page (WEB-25, WEB-40).
  Next.js offers one by default, and anybody could have it work on every image that Web serves. (for WEB-P7)
- **WEB-3** A request for a path that matches no route answers `404` with the not-found page, which links to the start page, or for a signed-in person as WEB-75 says. (for WEB-P5)
- **WEB-75** When the request's session resolves to a signed-in person, the not-found page links to `/home` instead of the start page. (not built)
  Without it, a participant is led out to the page for visitors. (for WEB-P4)

### Who may open a page

Constrained by [authentication](../../docs/system/identity-and-access.md#authentication) and [access is checked where data is read](../../.agents/rules/stack-web.md#route-files-appswebapp).

- **WEB-10** Before a private page reads or renders anything private, it resolves the session by sending the request's cookie header, and no other request header, to the API's current-user read, without caching and without following a redirect. (for WEB-P2)
- **WEB-11** When the API answers `401`, the private page redirects to the sign-in page and renders nothing private. (for WEB-P1, WEB-P2)
- **WEB-57** That redirect names the page the person asked for, its path and query, as the sign-in return destination ([AW-5](../../packages/web/authn/REQUIREMENTS.md)).
  The path and query are the ones the browser asked for, whether by a document load or a client-side navigation, without the framework's own request parameters. (for WEB-P1)
- **WEB-12** If the session cannot be resolved (an invalid API origin, a network failure, the deadline, a redirect, any status but `200` or `401`, or a body that fails the current-user schema), the page renders nothing private and shows the error page.
  It does not retry, and does not redirect to sign-in: an outage is not a sign-out. (for WEB-P2)
- **WEB-14** Every private page reads the session itself and ties its screen to it, so that a screen reached by client-side navigation under a changed session stops showing private content. (for WEB-P2)
- **WEB-65** The answer to a document request for a private page states the access in its status, before any part of the page: `307` when signed out, `500` when the session cannot be resolved, `404` for a refused operator.
  Without it, an outage would count as success, and anybody signed in could tell operators' pages from missing ones. (for WEB-P3, WEB-P10)

### The sign-in and the start page

- **WEB-58** When the request's session resolves to a signed-in person, the sign-in page renders nothing and redirects to its return destination if authn-web accepts it ([AW-5](../../packages/web/authn/REQUIREMENTS.md)), otherwise to `/home`.
  When the API answers `401`, or the session cannot be resolved, it renders the sign-in screen. (for WEB-P1)
- **WEB-15** The sign-in page shows its sign-in failure notice only when the `error` query value is exactly `signin`, the value authn-web sends the browser back with after a failed sign-in.
  Without it, the same words would answer another cause, such as a closed account ([AW-30](../../packages/web/authn/REQUIREMENTS.md)). (for WEB-P1)
- **WEB-59** The start page offers `/home` as its entrance when the request's session resolves to a signed-in person, and sign-in otherwise, including when the session cannot be resolved; it never redirects. (for WEB-P1)

### The header

Constrained by [getting around](../../docs/product/experience/getting-around.md) and the [WAI-ARIA landmarks](https://www.w3.org/WAI/ARIA/apg/practices/landmark-regions/).

- **WEB-60** Every page of the signed-in participant area has, before its screen's main region, one `header` holding a `nav` named Primary with the links Storyhand and Home to `/home`, My stories to `/stories`, New story to `/stories/new` and Account to `/account`.
  At 320 CSS pixels they wrap rather than hide. (for WEB-P4, WEB-P6)
- **WEB-77** That header holds no personal data and no link to the operator area.
  A navigation does not render it again, so a name in it could be that of an earlier session. (for WEB-P2, WEB-P3)
- **WEB-78** Each link of that header is a target of at least 44 by 44 CSS pixels.
  Without it, somebody with an unsteady hand would miss them. (for WEB-P6)
- **WEB-61** The header marks its link for the current page with `aria-current="page"`, and the link of the section the page lies in with `aria-current="true"`: My stories for `/stories` and every page below it except `/stories/new`, Account for `/account` and every page below it.
  No other link is marked. (for WEB-P4, WEB-P6)
- **WEB-72** A link of the header asks before it leaves a page that would lose something ([DS-56](../../packages/web/design-system/REQUIREMENTS.md#required-behavior)); declining stays on the page.
  The link to the page the participant is on leaves nothing, and does not ask. (for WEB-P4)
- **WEB-67** Every layout with a header begins with a "Skip to content" link, shown when focused.
  After it, Tab goes to the first control of the page's main region, in every state of the page.
  Nothing around a page takes the focus from a click: Tab after a click on text goes to the next control after it. (for WEB-P6)

### Waiting and failing

Constrained by [sanitized errors](../../docs/system/security-boundaries.md#trust-boundaries).

- **WEB-66** A client-side navigation to a page under a layout with a header shows a loading page below that header at once, until the server answers.
  The loading page has one main region and one level-one heading, and holds nothing private. (for WEB-P5)
- **WEB-28** When a page fails with an unexpected error, the person sees the error page with a retry action and nothing from the error's message, stack or input.
  For a failure while rendering on the server, the page shows the error's reference; for a failure in the browser, the reference its browser report records (WEB-54). (for WEB-P5, WEB-P8)
- **WEB-29** When the root layout itself fails, the person still sees an error page with a retry action. (for WEB-P5)
- **WEB-30** The retry action asks the server again for the part of the page that failed and shows the new answer, once per activation, so the page recovers when the failed read does. (for WEB-P5)
- **WEB-68** When a page under a layout with a header fails, that header stays and the error page takes the place of the page only, also in the answer to a document request whose header was already sent.
  That answer keeps its status `200`; WEB-30, WEB-42 and WEB-43 hold for it. (for WEB-P5)
- **WEB-69** A tab opened before a release loads the next page it navigates to as a whole document of the new release.
  Without it, the page would combine two builds, and could break. (for WEB-P5)

### The document

Constrained by [accessibility](../../docs/product/policies/accessibility.md#required-behavior) (WCAG 2.2 AA) and [personal settings](../../docs/product/experience/settings.md#required-behavior).

- **WEB-31** The root document declares its language as English.
  Without it, a screen reader would read the pages in the voice of another language. (for WEB-P6)
- **WEB-32** Every page has a title that names the page and the product, Storyhand, so that browser tabs and the announcement of a client-side navigation identify it (WCAG 2.4.2).
  A title holds nothing private: no name, story title or identifier.
  Without that, the browser's history would tell whoever uses it next. (for WEB-P2, WEB-P6)
- **WEB-33** The viewport never disables zooming. (for WEB-P6)
- **WEB-82** The start page, the error pages and the not-found page have one main region and one level-one heading each.
  Without them, somebody with a screen reader could not jump straight to the content. (for WEB-P6)
- **WEB-50** The first HTML of every page carries the signed-in person's display settings ([AN-54](../../packages/platform/authn/REQUIREMENTS.md)) as the design system's root settings ([DS-8](../../packages/web/design-system/REQUIREMENTS.md)).
  Where nobody is signed in, or a setting is not chosen, it carries none, and the browser's own preferences apply. (not built)
  Without it, a page would show the wrong scheme first and then correct itself. (for WEB-P6)
- **WEB-70** Every page under the signed-in participant area and the operator area asks search engines not to index it. (no reason found)

### The operator area

Constrained by [operator and developer access](../../docs/system/identity-and-access.md#operator-and-developer-access) and [authority comes from grants](../../docs/product/policies/operator-authority.md#authority-comes-from-grants).

- **WEB-16** An operator page renders operator content only after the API has admitted the session to the operator area, and each operator page checks admission itself. (for WEB-P3)
- **WEB-17** When the API denies admission ([ADW-1](../../packages/web/admin/REQUIREMENTS.md)), the operator page answers not found, as at an address that does not exist. (for WEB-P3)
- **WEB-18** When admission cannot be checked, the operator page shows only the unavailable state, with no operator content.
  That answer has the status `200`. (for WEB-P3)

### Protection of the browser

Constrained by the OWASP Secure Headers and Content Security Policy guidance and the [Next.js Content Security Policy guide](https://nextjs.org/docs/app/guides/content-security-policy).

- **WEB-24** Every response outside `/api` carries `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Resource-Policy: same-origin`, and forbids framing by any origin (`X-Frame-Options: DENY` and `frame-ancestors 'none'`).
  Without them, only the cookie's setting and each browser's defaults would protect a page, and another site could hold its window or load its files. (for WEB-P7)
- **WEB-25** Every page carries a Content Security Policy that runs a script only when it bears the response's own nonce (with `strict-dynamic`), loads style sheets, images and fonts from and opens connections to no origin but Web's own, and forbids plugins and a foreign base URL.
  Inline styles are allowed, because those of positioned components cannot carry a nonce. (for WEB-P7)
- **WEB-26** Every response outside `/api` carries a `Permissions-Policy` that disables the camera, microphone, geolocation and payment features.
  Without it, foreign code that did run in a page could ask the person for them. (for WEB-P7)
- **WEB-27** No response carries `X-Powered-By`. (no reason found)

### Settings and start

Constrained by [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials) and [artifacts are identified by content](../../docs/system/compatibility-and-delivery.md#rollout).

- **WEB-4** The production server reads its configuration from the process environment when it starts.
  The built artifact holds no environment-specific value or credential, so one artifact runs unchanged in every environment. (inspection) (for WEB-P8, WEB-P9)
- **WEB-5** No configuration value reaches browser code: Web declares no `NEXT_PUBLIC_` variable and no build-time `env` value. (for WEB-P8)
- **WEB-6** The API origin is valid only as the one address the API has inside a release, or, under the development server, as `https://127.0.0.1:<port>` with an explicit port from 1024 to 65535 and nothing else.
  Every other value is invalid.
  Without it, a mistyped setting could send people's session cookies to a foreign server. (for WEB-P2)
- **WEB-7** If a required setting is missing or invalid, the production server exits with a nonzero status before it serves a request, after one log record that names each invalid setting and never its value.
  The development server refuses to start if the API origin is missing or invalid. (for WEB-P9)
- **WEB-9** The development server reads configuration only from the checkout's `.env.web`: the launcher refuses to start Web while an application-local dotenv file that Next would load exists. (inspection)
  Without it, a forgotten file could change a setting unseen. (for WEB-P9)
- **WEB-63** A build contains source maps for browser code only when it is made to measure the end-to-end tests' coverage (`E2E_COVERAGE=1`); every other build, a released one included, has none. (no reason found)

### Health and stopping

Constrained by [health](../../docs/system/observability-and-operability.md#health), [old and new versions coexist](../../docs/system/compatibility-and-delivery.md#rollout) and Kubernetes pod termination.

- **WEB-34** `GET /healthz/live` and `GET /healthz/ready` answer `200` while the server accepts requests, from the process alone: they call no other service, consult no setting and are never cached.
  Once shutdown begins, neither answers (WEB-37).
  Without it, an outage of the API would make the orchestrator restart every copy of Web. (for WEB-P9)
- **WEB-37** When the server receives `SIGTERM` or `SIGINT`, it stops accepting connections, completes the requests already admitted, within the deadline of WEB-49, and exits. (for WEB-P9)
- **WEB-38** If an unhandled rejection or an uncaught exception reaches the production server process, it writes one log record with the error's class and without its message or stack, and exits with a nonzero status. (for WEB-P9, WEB-P10)

### Records of the server

Constrained by [telemetry](../../docs/system/observability-and-operability.md#telemetry); the signals are sent by [Observability](../../packages/foundation/observability/REQUIREMENTS.md).

- **WEB-39** The server enrolls in the common telemetry as `game-web`, with export off unless it is enabled. (for WEB-P10)
- **WEB-74** The server's loggers write from the level that `LOG_LEVEL` names.
  Without it, an operator cannot ask for more or less detail. (for WEB-P10)
- **WEB-40** Each request for a page or a route handler records one duration observation with its method, route template, status, and whether it completed or was aborted.
  Static assets are not observed. (for WEB-P10)
- **WEB-41** Each server-side request is one trace: a server span named by its route template, with a child span for each API call made while serving it, and that call carries the trace context to the API. (for WEB-P10)
- **WEB-42** Each failed server-side request (an unexpected error, a status of `500` or above, or an abort) writes one log record with the route template, the status or abort, the error's class, its reference and the trace identifier. (for WEB-P10)
- **WEB-43** The reference the error page shows (WEB-28) is the reference recorded for that failure (WEB-42), so a reference a person quotes finds its record. (for WEB-P10)
- **WEB-76** While telemetry export is off, WEB-42 and WEB-43 hold too, except for the trace identifier: the record names the error's class and reference, and a page that fails after its header was sent has one.
  Without it, only what Next.js prints names the reference, beside the message and stack that WEB-81 forbids. (for WEB-P10)

### Reports from the browser

The metrics are the [Core Web Vitals](https://web.dev/articles/vitals).

- **WEB-51** Every unhandled error in a page is reported from the browser with only its class, its reference and the template of the route where it happened, from the moment Web's own script starts, before the page is interactive. (for WEB-P10)
- **WEB-79** Each page load inside the sampling rate reports its largest contentful paint, interaction to next paint and cumulative layout shift, once each, with only the value and the template of the route it loaded at.
  Client navigation does not start a new page load, as in the Chrome UX Report. (for WEB-P10)
- **WEB-52** Web accepts a browser report only at its report endpoint, as a JSON body within the size limit that matches the report schema exactly.
  Anything else is refused with a `4xx` status and records nothing.
  Anybody can send there; without it, private or invented text could get into the log. (for WEB-P10)
- **WEB-54** Each accepted report becomes one observation of its metric, by route template, or, for an error, one log record with the route template, the error's class and its reference. (for WEB-P10)

### Development only

Constrained by [development and release separation](../../docs/system/security-boundaries.md#development-and-release-separation).

- **WEB-19** Under the development server, the inspection routes and panels for developers exist only with the inspection opt-in set to exactly `1`; with any other value they are absent. (for WEB-P8)
- **WEB-20** No build contains the inspection route or the panel code, whatever the opt-in is set to. (inspection)
  Without it, the code could be switched on where it must never run. (for WEB-P8)
- **WEB-62** The workbench page under `/dev/stories` answers not found, before it mounts its screen or anything reads inspection data, unless the workbench's own check says that it exists for this person ([SWB-1](../../packages/web/story-workbench/REQUIREMENTS.md)). (for WEB-P8)
- **WEB-21** With the panels on, the story and launch pages show the same player screens as without them, with the panels around them. (for WEB-P11)
- **WEB-22** Under the development server only, Web forwards `/api` and every path below it, and no other path, to the configured loopback API.
  In every other phase it forwards nothing: there, [the release chart](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md) (WL-6) routes `/api`. (for WEB-P8, WEB-P11)
- **WEB-23** The development forwarding verifies the API's certificate against the checkout's own API certificate, trusting no other authority and disabling no check, before it sends a cookie or a body; a foreign listener on the API's address, including after the API is replaced, receives no cookie. (demonstration) (for WEB-P2)
- **WEB-55** The development forwarding removes the `traceparent`, `tracestate` and `baggage` headers from each browser request it forwards, so only Web's own server sets trace context on a request to the API.
  Without it, a browser could put its requests into the trace of another. (for WEB-P10)

## Services

None: Web has no service classes; what its server does for a request is in the files of [`server/`](#files).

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
| `navigation/header-link.tsx`         | A link of the header: its 44 px touch target and its look when it is current (WEB-78).                                                                                      | Which link is current, or a question before leaving (`navigation/place-link.tsx`, `navigation/participant-header.tsx`)              |
| `navigation/participant-header.tsx`  | The one header of the participant area, with its places (WEB-60, WEB-72, WEB-77).                                                                                           | Marking the current page (`navigation/place-link.tsx`), or anything personal                                                        |
| `navigation/place-link.tsx`          | One header link, marked from the browser's current path, which asks before it leaves (WEB-61, WEB-72).                                                                      | The rule that decides the mark (`navigation/current.ts`)                                                                            |
| `navigation/skip-link.tsx`           | The link past a header to the content of the page (WEB-67).                                                                                                                 | The header itself (`navigation/participant-header.tsx`, admin-web) or the place it leads to (the layouts in `app/`)                 |
| `server/api-request.ts`              | The API origin and the cookie a package's server loader needs for this request (WEB-1, WEB-6).                                                                              | Reading the session (`server/session.ts`)                                                                                           |
| `server/browser-reports.ts`          | The report endpoint's handler: its size and rate limits, the report schema, and what an accepted report becomes, with the buckets of each vital (WEB-52 to WEB-54, WEB-56). | The metrics and the log it writes to (`app/browser-reports/route.ts`), sending a report (`telemetry/send-report.ts`)                |
| `server/operator-entry.ts`           | Who may see a Control page: the signed-in user and what the API says of the operator, not found when refused, or nothing when it cannot be told.                            | The markup of a page (`app/(control)/`) or the session read (`server/session.ts`)                                                   |
| `server/request-telemetry.ts`        | One duration, one trace and, for a failure, one record of each request the server receives (WEB-40 to WEB-43, WEB-47, WEB-76, WEB-80).                                      | Starting telemetry (`instrumentation-node.ts`), the route templates (`telemetry/routes.ts`)                                         |
| `server/requested-path.ts`           | The path and query the browser asked for, and the header that carries them to a page (WEB-57).                                                                              | Which destination sign-in accepts (authn-web)                                                                                       |
| `server/session.ts`                  | The session read, what each answer means, the redirect of a private page and the lenient read of a public one (WEB-10 to WEB-12, WEB-46, WEB-48, WEB-57 to WEB-59).         | The rule for a valid API origin (`config/api-internal-url.ts`)                                                                      |
| `story-host/dev.tsx`                 | The player screens with the developer panels around them (WEB-19, WEB-21).                                                                                                  | When it replaces the ordinary host (`next.config.ts`)                                                                               |
| `story-host/ordinary.tsx`            | The player screens and nothing else, with the names and props both hosts export (WEB-20, WEB-21).                                                                           | Any trace of the panels (`story-host/dev.tsx`)                                                                                      |
| `telemetry/browser-reports.tsx`      | Reports the page load's vitals, sampled and once each (WEB-79).                                                                                                             | Unhandled errors (`telemetry/unhandled-errors.ts`), or how a report is sent (`telemetry/send-report.ts`)                            |
| `telemetry/routes.ts`                | Every route template telemetry may name, and the one that serves a path (WEB-40, WEB-47).                                                                                   | Routing (Next's `app/`)                                                                                                             |
| `telemetry/send-report.ts`           | One report sent as a beacon under a route template, with an error reduced to its class and a reference (WEB-47, WEB-51, WEB-79).                                            | When something is reported (`telemetry/browser-reports.tsx`, `telemetry/unhandled-errors.ts`, `telemetry/use-failure-reference.ts`) |
| `telemetry/unhandled-errors.ts`      | Reports every unhandled error and rejection of the document from the moment it is called (WEB-51).                                                                          | When that is (`instrumentation-client.ts`), or what an error is reduced to (`telemetry/send-report.ts`)                             |
| `telemetry/vitals.ts`                | The names of the Web Vitals that are reported and accepted (WEB-52, WEB-79).                                                                                                | Their buckets (`server/browser-reports.ts`) or sampling (`telemetry/browser-reports.tsx`)                                           |
| `telemetry/use-failure-reference.ts` | The reference an error page shows: the server's, or a new one reported once (WEB-28, WEB-43).                                                                               | What the error page says (`app/error.tsx`, `app/global-error.tsx`)                                                                  |

## Owned data

None: Web keeps nothing but its build and the diagnostics it has not sent yet (WEB-45).

## Invariants

- **WEB-44** A module that reads the cookie, the API origin or the environment is server-only, and no browser module imports it. (inspection)
  Without it, a setting could end up in what a browser downloads. (for WEB-P8)
- **WEB-45** Web keeps no state between requests except its build output and process telemetry, so any replica serves any request and a restart loses nothing. (inspection) (for WEB-P9)
- **WEB-46** Web keeps no resolved session, rendered page, data or API response that carries private content beyond the request it belongs to, and every response that carries private content forbids storage by any cache. (for WEB-P2)
- **WEB-47** Web's diagnostics, including what it records from browser reports, carry route templates, methods, statuses, durations, the values of web vitals, error classes, references and trace identifiers only: never a URL, a path or query value, a header, a cookie, a user or story identifier, or an error's message or stack.
  What Next.js prints beside them is WEB-81. (for WEB-P10)
- **WEB-81** Of the error of a failed request, the server's output holds only its class and its reference, whoever writes it. (not built)
  Without it, whatever an error quotes, such as somebody's text, could end up in the log. (for WEB-P10)

## Bounds

- **WEB-48** **Limit:** no API call Web makes while serving a request waits without a deadline.
  The session read is abandoned at its deadline and treated as unresolved (WEB-12). (for WEB-P5)
- **WEB-49** **Limit:** shutdown completes within the shutdown deadline, which is shorter than the orchestrator's termination grace period.
  Requests still running at the deadline are abandoned and the process exits with a nonzero status.
  Without it, the orchestrator would kill the process, and nothing would say that requests were cut off. (for WEB-P9)
- **WEB-53** **Limit:** the report endpoint records at most the report rate limit per process; a report beyond it is refused with `429` and records nothing.
  Without it, anybody could flood the log and hide what matters in it. (for WEB-P10)
- **WEB-56** **Objective:** at the 75th percentile of real-user reports per route template over seven days, largest contentful paint is at most 2.5 s, interaction to next paint at most 200 ms and cumulative layout shift at most 0.1, the Core Web Vitals "good" thresholds. (demonstration) (for WEB-P5)
- **WEB-71** **Limit:** the JavaScript a route loads first, compressed with gzip, is at most the limit of that route, and every route has one.
  It holds Zod, the library that checks data, at most once.
  Code loaded later, styles and images are not counted.
  Without it, pages would grow unseen, and come slowly over a mobile connection. (for WEB-P5)

| Policy value           | Value                                                                                                                      | Serves |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------ |
| `REQUEST_TIMEOUT_MS`   | 10 s, in [`session.ts`](src/server/session.ts)                                                                             | WEB-48 |
| `SHUTDOWN_DEADLINE_MS` | 20 s, in [`instrumentation-node.ts`](instrumentation-node.ts); with the chart's 5 s before the stop, under its 30 s        | WEB-49 |
| `REPORT_LIMIT_BYTES`   | 4 KiB, in [`browser-reports.ts`](src/server/browser-reports.ts)                                                            | WEB-52 |
| `REPORTS_PER_SECOND`   | 50 for each process, in [`browser-reports.ts`](src/server/browser-reports.ts)                                              | WEB-53 |
| `VITALS_SAMPLE_RATE`   | 1, every page load, while traffic is small, in [`browser-reports.tsx`](src/telemetry/browser-reports.tsx)                  | WEB-79 |
| `LIMITS`               | 5 to 8 percent above the size when each was set, in [`page-weight.integration.ts`](test/server/page-weight.integration.ts) | WEB-71 |

## Best effort

- **WEB-80** A diagnostic that cannot be recorded or delivered is lost and changes nothing else: no page and no start waits for it, fails because of it or looks different, and a browser sends no report again. (for WEB-P10)

## Concerns

| Concern                   | Answer                                                                                                         |
| ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Authorization             | WEB-10 to WEB-12, WEB-14, WEB-16 to WEB-18, WEB-62, WEB-65; what may be read or changed is the API's to decide |
| Untrusted input           | WEB-15, WEB-52, WEB-55, WEB-57, WEB-58; a screen's own address is read by its package                          |
| Secrets and personal data | WEB-4 to WEB-6, WEB-10, WEB-23, WEB-32, WEB-44, WEB-46, WEB-47, WEB-77, WEB-81                                 |
| Concurrent calls          | WEB-45, WEB-46: requests share nothing                                                                         |
| Repetition and retry      | WEB-12, WEB-30, WEB-79, WEB-80                                                                                 |
| A dependency fails        | WEB-12, WEB-18, WEB-34, WEB-48, WEB-58, WEB-59, WEB-80                                                         |
| Atomicity                 | None: Web writes no product data.                                                                              |
| Retention and erasure     | WEB-46                                                                                                         |
| Telemetry                 | WEB-39 to WEB-43, WEB-47, WEB-51, WEB-54, WEB-74, WEB-76, WEB-79                                               |
| Paid or external calls    | None: Web's server calls only our API, and only to read.                                                       |

## Not required

- What each screen shows, its states, copy and accessibility: the web package that owns it ([web packages](../../docs/architecture/building-blocks.md#web-packages)).
- Sign-in, sign-out, the provider redirect and which return paths a sign-in may name: [authn-web](../../packages/web/authn/REQUIREMENTS.md) and [Authn](../../packages/platform/authn/REQUIREMENTS.md).
- Deadlines, cancellation and error decoding of the API calls a package's server loader makes: [web-http](../../packages/web/http/REQUIREMENTS.md).
- A `proxy.ts` access gate: each page checks its own session where it reads ([stack conventions](../../.agents/rules/stack-web.md#route-files-appswebapp)).
- Rate limiting of the API's routes: the [API](../api/REQUIREMENTS.md).
- Encryption in release, and telling browsers to come back only encrypted: [the release gateway](../../infra/kubernetes/platform/gateway/REQUIREMENTS.md) (GW-2, GW-7).
- Taking a copy out of routing before it is stopped, and keeping the health probes from the public: [the release chart](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md) (WL-14, WL-16).
- Starting an ended server again: the orchestrator.
- Offline use, a service worker and installation as an app.
- Languages other than English.

## Open questions

### Defects to fix

Here a page above this set says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** when a page fails on the server, Next.js prints the error itself to the server's output, with its message and stack, beside our own record. [Logs never hold an error's message](../../docs/system/privacy-and-data-lifecycle.md#invariants). What is exported does not have it. Next.js 16 prints the error itself after our `onRequestError` hook. Its `quiet` switch exists only for a custom server, which cannot be used with standalone output. Decides: the tech lead, how. Waits: WEB-P10, WEB-81.
- **Defect:** the not-found page leads everybody to the start page, though [the signed-in experience does not lead back to it](../../docs/product/experience/first-contact.md#landing). Decides: the tech lead, how. Waits: WEB-P4, WEB-75.
- **Defect:** the web program asks the API who a visitor is from its own address, for everybody. Once refused requests are counted by address, all visitors without a sign-in would share one limit. Target, before that counting begins: it passes on the visitor's address that the Gateway gave it, and the API believes it only from there. Decides: the tech lead, how. Waits: WEB-10 ([#340](https://github.com/DenisSkulovic/offscreen-rpg/issues/340)).
- **Defect:** when a request is refused as one too many, the membership page and Control say that nobody knows whether it was done. Target: they say "too many requests, nothing was done", and a page that meets the limit says to wait and does not fail. Decides: the tech lead, how. Waits: WEB-10 ([#340](https://github.com/DenisSkulovic/offscreen-rpg/issues/340)).
- **Defect:** a record of an error names neither the version of the program nor, for a browser's error, the script file, line and column, so it cannot be traced to its place in the code. A release has no source maps to read such a place with; kept for our own use and not published, they would allow it. Decides: the tech lead, how. Waits: WEB-42, WEB-54, WEB-63 ([#364](https://github.com/DenisSkulovic/offscreen-rpg/issues/364)).
- **Defect:** a request that the visitor leaves early is written as an error, so ordinary visits look like failures. Decides: the tech lead, how. Waits: WEB-42 ([#364](https://github.com/DenisSkulovic/offscreen-rpg/issues/364)).
- **Defect:** a page sends every report of an error, without a limit of its own, so a page that fails in a loop keeps reporting. Decides: the tech lead, how. Waits: WEB-51, WEB-53 ([#364](https://github.com/DenisSkulovic/offscreen-rpg/issues/364)).
- **Defect:** there is no icon. Browsers ask for one on a first visit and get the whole page for a wrong address. A plain letter in the colors of the design will do until there is a sign of its own. Decides: the owner, what the icon looks like ([#365](https://github.com/DenisSkulovic/offscreen-rpg/issues/365)).
- **Defect:** the start page and the sign-in page wait for the API, up to 10 seconds when it is slow, also when the visitor has no session that could be checked. Decides: the tech lead, how. Waits: WEB-58, WEB-59 ([#365](https://github.com/DenisSkulovic/offscreen-rpg/issues/365)).
- **Defect:** while a release replaces the web program, a page made by one version can ask the other for its scripts. Each copy holds only its own, so they are not found: the page is shown and no button works. Missing scripts are not counted, and the present test keeps the same scripts and cannot notice. Recommended: serve the scripts of the last versions from one place that every copy reads. Decides: the tech lead, how. Waits: WEB-P5, WEB-69 ([#362](https://github.com/DenisSkulovic/offscreen-rpg/issues/362)).
- **Defect:** Web does not end its telemetry when it stops, so the signals of its last seconds are probably lost at each deploy. This was read from the code, not observed. Decides: the tech lead, how. Waits: WEB-P10, WEB-37 ([#164](https://github.com/DenisSkulovic/offscreen-rpg/issues/164)).

### Questions for the owner

No question was found: what is open here is settled by the pages above, or is technical.

### For the tech lead to find out

- **Not built yet:** the start page as the [product](../../docs/product/experience/first-contact.md#required-behavior) wants it: a living scene, an entrance to begin a story, and the demonstration. No web package has them in its set. Recommended: one package of their own, whose screen Web then shows at `/`. Decides: the tech lead, when. Waits: WEB-P1, WEB-1, WEB-59.
- **Not built yet:** display settings on every page, which wait for a place to store them ([AN-54](../../packages/platform/authn/REQUIREMENTS.md#for-the-tech-lead-to-find-out)). Decides: the tech lead, when. Waits: WEB-P6, WEB-50.
- **Needs clarification:** are the pages quick enough? Browsers report it (WEB-79), but nobody has looked at seven days of real use. Decides: the tech lead, once there are visitors. Waits: WEB-P5, WEB-56.
- **Needs clarification:** what goes wrong if private pages do not ask search engines to stay away? A search engine is never signed in, so it is sent to sign in and never sees the request. Recommended: keep it, it costs nothing. Decides: the tech lead. Waits: WEB-70.
- **Needs clarification:** what goes wrong with `X-Powered-By`? OWASP advises against it, but the addresses of our scripts name the framework too. Recommended: keep the rule, it costs nothing. Decides: the tech lead. Waits: WEB-27.
- **Needs clarification:** what goes wrong if a release has source maps for browser code? They hold no secret, and a browser loads them only for a developer. They would let a developer read an error of a released page. Recommended: keep the rule until somebody needs them. Decides: the tech lead. Waits: WEB-63.
