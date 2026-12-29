# apps/api requirements

- **ID prefix:** `API`
- **Kind:** app
- **Owns:** what holds for every request that reaches Storyhand: who may make it, how much of it is taken, the form of its answer and of its refusal, what is recorded of it; and the start, the health and the stop of this application.
- **Does not own:** what a story, an account or a membership may do ([the domain and commerce packages](../../docs/architecture/building-blocks.md)), who may read what (the package that owns it), making and checking a session ([AuthN](../../packages/platform/authn/REQUIREMENTS.md)), what telemetry is and where it goes ([Observability](../../packages/foundation/observability/REQUIREMENTS.md)), the edge and TLS of a release ([Gateway](../../infra/kubernetes/platform/gateway/REQUIREMENTS.md)).

## Purpose

The one door through which the pages of Storyhand read and change anything: it lets a request in or refuses it, hands it to the package that owns the matter, and answers in one form ([decision 0006](../../docs/decisions/0006-nestjs-api.md)).
Consumers: the browser through the [web packages](../../docs/architecture/building-blocks.md#web-packages), the Web server's read of the session, Stripe, the platform that runs the application, and developers and operators on their own machine.

## Promises

- **API-P1** **Only who is signed in, and only what is theirs.** Without an account one can only sign in; besides that, only the payment service and the platform that runs us are let in. Who asks is taken from the sign-in alone, never from what a browser claims. What belongs to somebody else looks as if it did not exist. While it cannot be checked who is asking, nobody is let in.
  For: [authentication](../../docs/system/identity-and-access.md#authentication), [authorization](../../docs/system/identity-and-access.md#authorization), [who sees a story](../../docs/product/policies/privacy-and-data.md#who-sees-a-story), [Web](../web/REQUIREMENTS.md) (WEB-10 to WEB-12).
- **API-P2** **Nobody acts through somebody else's browser.** A page that was opened under an earlier sign-in is refused and learns why, and hears nothing more. Another website can neither change anything in a person's name nor read their answers.
  For: [a browser never acts under another session](../../docs/system/identity-and-access.md#authentication), [web-http](../../packages/web/http/REQUIREMENTS.md) (WH-2, WH-23, WH-34), [authn-web](../../packages/web/authn/REQUIREMENTS.md) (AW-17).
- **API-P3** **Private things stay private.** An answer holds only what was agreed for it, and nothing on the way may keep a copy; only the reader's own browser may keep a story's picture, and asks before a page shows it again. A refusal tells nothing of what went wrong inside. What the application writes down about its work holds nothing that a person wrote or sent, and does not say who they are.
  For: [what a response carries](../../docs/system/privacy-and-data-lifecycle.md#what-a-response-carries), [no private content in ordinary telemetry](../../docs/system/privacy-and-data-lifecycle.md#invariants), [sanitized errors](../../docs/system/security-boundaries.md#trust-boundaries).
- **API-P4** **A refusal says why.** It has one form and one of a fixed list of reasons, so that a page can say: sign in again, reload, wait this long, your allowance is used up. Trouble on our side never looks like a mistake of the person, or like something that does not exist. A sign-in that fails at its last step leads back to the sign-in page instead.
  For: [states](../../docs/product/experience/reading-and-choosing.md#states), [signing in](../../docs/product/experience/first-contact.md#signing-in), [the membership page](../../docs/product/experience/membership.md#required-behavior), [web-http](../../packages/web/http/REQUIREMENTS.md) (WH-13, WH-26).
- **API-P5** **Nothing is done twice, and nothing accepted is lost.** Whoever sends the same start, choice or retry again gets the one that already exists. "Received" is answered only once it is stored, and the work goes on even if this application stops. Where nobody can say whether a change was made, the answer says so. News from the payment service is treated in the same way.
  For: [never charged twice](../../docs/product/policies/charges-and-spending.md#invariants), [command identity](../../docs/system/data-integrity.md#required-behavior), [admitted work survives, unknown outcomes](../../docs/system/durability-and-recovery.md#required-behavior), [Billing](../../packages/commerce/billing/REQUIREMENTS.md) (BIL-P2, BIL-P4).
- **API-P6** **Nobody can use it up for the others.** In a minute, an account can ask only so often and begin only so much writing, and so can everybody behind one network address where no account is needed. What is sent has a largest size, and a slow sender is not waited for without end. One thing is open: requests without a valid sign-in are not counted everywhere.
  For: [admission and bounds](../../docs/system/performance-and-capacity.md#admission-and-bounds), [work is bounded by construction](../../docs/system/performance-and-capacity.md#invariants), [Stories](../../packages/domain/stories/REQUIREMENTS.md#not-required).
- **API-P7** **What the pages need is here, and its owner decides.** Beginning, continuing and reading a story, its Library and pictures, hearing that it changed, looking after a membership: a page asks here. Each question goes to the one part that is responsible, and that part alone sets the rules. What is not set up says so, and the rest works. While the service that runs the writing is down, the rest works too, and a choice is still received. Drafts, personal settings and closing an account, among others, have no place here yet.
  For: [the experience pages](../../docs/product/README.md), [one authority per fact](../../docs/system/data-integrity.md#invariants), [Story Play](../../packages/domain/story-play/REQUIREMENTS.md), [Billing](../../packages/commerce/billing/REQUIREMENTS.md) (BIL-P8), [personal settings](../../docs/product/experience/settings.md#personal-settings).
- **API-P8** **The tools of developers and operators work on their machine, and nowhere else.** Looking into how a story was written, the operators' pages and the page that describes this application exist only in local development. A release does not contain them, and refuses to start when it is told to open stories to developers.
  For: [development and release separation](../../docs/system/security-boundaries.md#development-and-release-separation), [operator and developer access](../../docs/system/identity-and-access.md#operator-and-developer-access), [Admin](../../packages/domain/admin/REQUIREMENTS.md) (AD-P10), [the workbench](../../packages/web/story-workbench/REQUIREMENTS.md).
- **API-P9** **A wrong setup does not start.** The application starts only when every setting is right, and a right setting does what it says. One setting is only tried: an address of the writing service that does not answer is reported, and the application starts. When a start fails, everything that was opened is closed again. The operator learns which settings were wrong or what could not be opened.
  For: [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials), [AuthN](../../packages/platform/authn/REQUIREMENTS.md) (AN-P9), [ready-made prompts](../../packages/domain/content-packages/REQUIREMENTS.md).
- **API-P10** **The operator can see what happened.** Every request leaves one line with its number, its result and the time it took, and failures of ours stand out. The answer carries the same number. In development, one click can be followed from the page to the start of the writing. Keeping these records never changes an answer.
  For: [useful diagnostic coverage](../../docs/system/observability-and-operability.md#telemetry), [telemetry never changes an outcome](../../docs/system/observability-and-operability.md#invariants), [the Worker](../worker/REQUIREMENTS.md) (WRK-42, WRK-59).
- **API-P11** **Whoever builds a page can rely on it.** One description names everything that can be asked, what it needs, what it answers and why it can be refused, and it always matches what is built. There is one way to ask for each thing. While a new release is brought in, the pages of the one before go on working.
  For: [input is validated at every boundary](../../docs/system/security-boundaries.md#trust-boundaries), [rollout](../../docs/system/compatibility-and-delivery.md#rollout), [the web packages](../../docs/architecture/building-blocks.md#web-packages), [web-http](../../packages/web/http/REQUIREMENTS.md).
- **API-P12** **A stop cuts nobody off.** The platform can always ask whether the application is alive and ready. When it stops, it takes nothing new and finishes what has begun, within a fixed time. After a failure that nobody expected, it ends and does not go on damaged.
  For: [health](../../docs/system/observability-and-operability.md#health), [admitted work survives](../../docs/system/durability-and-recovery.md#required-behavior), [rollout](../../docs/system/compatibility-and-delivery.md#rollout), [the release's workloads](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md) (WL-4, WL-16).

## Interface

### Offers

| Name                                                                                        | Kind                  | Statements                                                         |
| ------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------ |
| [`openapi.json`](openapi.json): every route, with its input, answers and refusals           | generated description | API-80, API-81                                                     |
| Its area Sign-in: signing in and out, and `GET /api/me`                                     | routes                | API-17, API-22, API-68, API-88                                     |
| Its areas Stories, Story library, Story catalogue and Collections                           | routes                | API-1, API-4, API-31 to API-33, API-79, API-87, API-111 to API-113 |
| `GET /api/stories/:storyId/events`                                                          | event stream          | API-24, API-25, API-38, API-39, API-66, API-99                     |
| Its area Billing: the membership routes and Stripe's webhook                                | routes                | API-70, API-71, API-75 to API-77, API-92                           |
| Its areas Local inspection and Local staff                                                  | routes, local only    | API-2, API-3, API-26, API-40, API-67, API-74, API-103              |
| `/healthz/live`, `/healthz/ready`                                                           | probes                | API-54, API-55                                                     |
| `/api/docs`, `/api/docs/json`                                                               | page, local only      | API-82                                                             |
| `X-Request-Id` on every answer                                                              | header                | API-47                                                             |
| `@offscreen/api/app`: `createApp`, `SERVER_TIMEOUTS`; `@offscreen/api/config`: four readers | exports               | API-72                                                             |

### Errors

These are all the codes, and no answer has another (API-41). The third column speaks of a command, and of this sending of it: an earlier one under the same identity may have been stored. A read changes nothing. `Unknown` means that the client reads the same operation (API-46).

| Error                                                                                       | Means                                                                                                                 | What changed                                                                               | Statements                     |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------ |
| 400 `invalid_request`                                                                       | The body, an identifier or a query field is not well formed                                                           | Nothing                                                                                    | API-12, API-14, API-90         |
| 400 `web_owner_malformed`                                                                   | The owner tag is unreadable, or there are two                                                                         | Nothing                                                                                    | API-23, API-24, API-100        |
| 400 `invalid_signature`, `livemode_refused`                                                 | To Stripe alone: the signature does not hold, or the event is not from test mode                                      | Nothing                                                                                    | API-70                         |
| 401 `unauthenticated`                                                                       | There is no valid session                                                                                             | Nothing; for a staff change unknown ([AD-28](../../packages/domain/admin/REQUIREMENTS.md)) | API-13, API-18                 |
| 402 `allowance_used_up`                                                                     | The account's allowance cannot pay for it                                                                             | Nothing                                                                                    | API-41                         |
| 403 `forbidden`                                                                             | The caller is no operator, or AuthN refuses the origin or an address of a sign-in or sign-out                         | Nothing                                                                                    | API-41                         |
| 403 `invalid_origin`                                                                        | A change does not come from the Web application                                                                       | Nothing                                                                                    | API-11                         |
| 404 `not_available`                                                                         | There is no such route here, or what it names is missing or not for this caller                                       | Nothing                                                                                    | API-10, API-21, API-75         |
| 404 `not_found`                                                                             | The story, or what is asked for in it, is missing or not for this caller                                              | Nothing by a first command; one sent again may have been stored before                     | API-21                         |
| 409 `web_owner_changed`                                                                     | The browser now belongs to another session, so the page drops what it shows; it is no conflict in the story           | Nothing; for a staff change unknown ([AD-28](../../packages/domain/admin/REQUIREMENTS.md)) | API-23, API-24, API-100        |
| 409 `already_chosen`, `out_of_date`, `not_retryable`                                        | The story has moved on: another option was chosen, the passage is no longer the latest, the attempt cannot be retried | Nothing                                                                                    | API-41                         |
| 409 `being_written`, `decision_open`, `setup_too_large` (not built)                         | A setup is being written, waits for a decision, or is too large for the new prompt                                    | Nothing                                                                                    | API-41, API-114                |
| 409 `maximum_changed`                                                                       | The step costs more than the view said; the answer holds the new `maximum`                                            | Nothing                                                                                    | API-31, API-42                 |
| 409 `start_conflict`                                                                        | The client's key belongs to another start                                                                             | Nothing by this command; a start with that key may exist                                   | API-31                         |
| 409 `already_subscribed`, `no_customer`                                                     | The account has a membership already, or none to manage                                                               | Nothing                                                                                    | API-76                         |
| 409 `allowance_*` and `freeze_*`: `_revision_mismatch`, `_command_conflict`, `_unavailable` | A staff change was overtaken, or does not fit ([Admin](../../packages/domain/admin/REQUIREMENTS.md#errors))           | Nothing                                                                                    | API-41                         |
| 413 `body_too_large`                                                                        | The body is over the limit of its route                                                                               | Nothing                                                                                    | API-12                         |
| 415 `unsupported_media_type`                                                                | The body is not of the type the route takes, or is encoded                                                            | Nothing                                                                                    | API-12, API-98                 |
| 422 `profile_unavailable`, `mode_unavailable`, `inspection_unavailable`, `not_offered`      | It is well formed, but what it names is not offered now; that can change                                              | Nothing                                                                                    | API-41                         |
| 428 `web_owner_required`                                                                    | The owner tag is missing                                                                                              | Nothing                                                                                    | API-23, API-24, API-100        |
| 429 `rate_limited`                                                                          | This caller is over a limit of this route or stream; the others stay open                                             | Nothing                                                                                    | API-27, API-28, API-66         |
| 500 `internal_error`                                                                        | A failure of ours                                                                                                     | Unknown                                                                                    | API-43                         |
| 502 `billing_failed`                                                                        | Stripe refused the request                                                                                            | No page is opened ([Billing](../../packages/commerce/billing/REQUIREMENTS.md#errors))      | API-76                         |
| 503 `retry_later`                                                                           | Stripe gave no final answer                                                                                           | Unknown at Stripe; a repeat makes no second checkout                                       | API-45, API-76                 |
| 503 `content_busy`                                                                          | Too many texts are being read at once                                                                                 | Nothing                                                                                    | API-45                         |
| 503 `writing_paused`, `writing_unavailable`                                                 | An operator froze spending, or the platform cannot write now                                                          | Nothing                                                                                    | API-41                         |
| 503 `unavailable`                                                                           | Something it needs is missing, cannot be reached or is stopping                                                       | Nothing where API-4, API-18 or API-58 answers so, otherwise unknown                        | API-4, API-18, API-87, API-102 |
| 503 `outcome_unknown`, or no answer at all                                                  | Nobody can say whether it was stored                                                                                  | Unknown                                                                                    | API-46, API-104                |

### Configuration

| Setting                                                                                                                       | Required                                                                    | Checked by                                         | Statements           |
| ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------- | -------------------- |
| `API_HOST`, `API_PORT`                                                                                                        | No                                                                          | `readConfig`                                       | API-5                |
| `API_TRUSTED_PROXY_HOPS`                                                                                                      | No                                                                          | `readConfig`                                       | API-30               |
| `REDIS_URL`                                                                                                                   | With the story settings                                                     | `readConfig`                                       | API-7, API-29        |
| `DATABASE_URL` and the bounds of the pool                                                                                     | The first                                                                   | `@offscreen/db`                                    | API-5, API-55        |
| The settings of sign-in                                                                                                       | [AuthN](../../packages/platform/authn/REQUIREMENTS.md#configuration)        | `@offscreen/authn`                                 | API-5, API-11        |
| `STARTER_CONTENT_DIR`, `TEMPORAL_ADDRESS`, `TEMPORAL_NAMESPACE`, `TEMPORAL_TASK_QUEUE`, `PAYLOAD_CODEC_KEYS`, `WRITER_ROUTES` | All or none                                                                 | `readStoryConfig`                                  | API-4, API-7         |
| `OBJECT_STORAGE_*`                                                                                                            | With the story settings                                                     | `@offscreen/object-storage`                        | API-7                |
| `STORYTELLER_REVISION_CACHE`                                                                                                  | No; only with the story settings                                            | `readStoryConfig`                                  | API-86               |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_MEMBERSHIP_PRICE_ID`                                                    | All or none                                                                 | `@offscreen/billing`                               | API-7, API-75        |
| `OFFSCREEN_DEPLOYMENT`                                                                                                        | For scripted writing and inspection; only with the story settings           | `readStoryConfig`                                  | API-3, API-74        |
| `DEV_INSPECTORS`, `PREVIEW_SUBSCRIBER_REDIS_URL`                                                                              | No; refused outside `development-poc`                                       | `readInspectionConfig`, `readPreviewSubscriberUrl` | API-2, API-3, API-74 |
| `DEV_API_TLS_CERT_FILE`, `DEV_API_TLS_KEY_FILE`                                                                               | Both or none                                                                | `HostTlsClient`                                    | API-9                |
| `ADMIN_DATABASE_URL`, `--environment`, `--profile`                                                                            | In the local staff entry                                                    | `LocalAdminService`                                | API-67               |
| The settings of telemetry                                                                                                     | [No](../../packages/foundation/observability/REQUIREMENTS.md#configuration) | `readTelemetryConfig`                              | API-89               |
| `OFFSCREEN_DOCUMENT_STORE`, `OFFSCREEN_DOCUMENT_ROOT`, `OFFSCREEN_DEFAULT_RULE_ROOT_HASH`, `OFFSCREEN_DEFAULT_RULE_SOURCE`    | Refused                                                                     | `readConfig`                                       | API-5                |

## Required behavior

### What it is made of

Constrained by the [law of this application](../../.agents/rules/architecture-boundaries.md#appsapi--a-conventional-nestjs-foundation) and by [development and release separation](../../docs/system/security-boundaries.md#development-and-release-separation).

- **API-1** A handler checks its input, hands it to the operations of the one package that owns the matter, and maps the result.
  The API holds no business rule, SQL, transaction control, retry or provider call. (inspection)
  Without it, a rule would hold at this door and not for the Worker. (for API-P7)
- **API-4** While Story Play or the starter prompts are missing, as without the story settings, a route that needs them answers `503` `unavailable` and calls no operation.
  Without it, a person would read that their story does not exist. (for API-P4, API-P7)
- **API-2** The release entry contains no developer inspection and no staff route.
  When `DEV_INSPECTORS` or `PREVIEW_SUBSCRIBER_REDIS_URL` is present, even empty, it refuses to start, before it starts telemetry or opens a connection. (for API-P8)
- **API-3** Developer inspection, which is every view of a story that its participants do not have, exists only in `development-poc`, and staff routes only in the local staff entry.
  Elsewhere their addresses answer `404`. (for API-P8)
- **API-67** The local staff entry starts only when the checkout, the ordinary database login and the staff login match its local profile, and the staff login holds exactly the granted rights.
  Otherwise it refuses to start, and no staff pool stays open. (for API-P8)
- **API-74** In `development-poc`, where `PREVIEW_SUBSCRIBER_REDIS_URL` names a Redis user other than that of `REDIS_URL`, the API receives the Worker's live previews and offers them to developer inspection ([SP-181](../../packages/domain/story-play/REQUIREMENTS.md#best-effort)).
  Without the setting there is no preview. (for API-P8)

### Settings

Constrained by [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials).

- **API-5** The settings are read from the environment of the process and checked once, at the start.
  If one is invalid, or a retired one still has a value, the start fails before the listener opens.
  Without the last, an operator would rely on a setting that nothing reads. (for API-P9)
- **API-6** The error of a refused setting names the invalid settings, and never a value or what a file holds. (for API-P3)
- **API-7** The settings of one capability are all absent or all valid; a part of them refuses the start.
  `REDIS_URL` is a capability of its own, which the story settings need too. (for API-P9)
- **API-9** Where the local certificate and its key are configured, the API serves HTTPS with them; where neither is, plain HTTP.
  One without the other, or a pair that cannot be read, refuses the start.
  Without it, the local Web server could not tell this API from a stranger's ([WEB-23](../web/REQUIREMENTS.md)). (for API-P9)
- **API-86** `STORYTELLER_REVISION_CACHE`, which is `on` unless it says `off`, decides whether built-in storytellers are kept in memory ([SP-239](../../packages/domain/story-play/REQUIREMENTS.md#storytellers-in-memory)); any other value is refused. (for API-P9)
- **API-89** The settings of telemetry are read by `readTelemetryConfig` ([Observability](../../packages/foundation/observability/REQUIREMENTS.md#configuration-reading)). (inspection)
  Without it, one setting would mean different things in our applications. (for API-P9)

### What a request may be

Constrained by [trust boundaries](../../docs/system/security-boundaries.md#trust-boundaries) and [admission and bounds](../../docs/system/performance-and-capacity.md#admission-and-bounds). A refusal of this group is made before any operation is called, and changes nothing.

- **API-10** Under `/api`, a request reaches a route only by its exact method and path: a trailing slash, another letter case or `HEAD` reaches none.
  Any other request there, also for a retired route, answers `404` `not_available`, to a `HEAD` without a body. (for API-P11)
- **API-11** If a request that changes something (`POST`, `PUT`, `PATCH`, `DELETE`) under `/api` does not carry the `Origin` of the Web application, it answers `403` `invalid_origin`.
  Excluded are the authentication routes, whose origin AuthN checks ([AN-9, AN-30](../../packages/platform/authn/REQUIREMENTS.md)), and Stripe's webhook, which its signature admits (API-70). (for API-P2)
- **API-12** A body over the limit of its route answers `413` and is not read past that limit.
  On a route that takes JSON, a body that is not `application/json`, or is content-encoded, answers `415`, and malformed JSON `400`.
  For an encoded body, API-98 names the routes where this is not built. (for API-P4, API-P6)
- **API-98** A sign-in, a sign-out and Stripe's webhook refuse a content-encoded body with `415` too. (not built)
  Without it, the bytes that Billing is given are not those that arrived, and one kind of body is taken at some addresses and refused at others. (for API-P5, API-P11)
- **API-13** A story start without a session cookie answers `401` before its body is read.
  Without it, any request, even one with no cookie at all, could make the API read the largest body that it takes as JSON. (for API-P6)
- **API-14** Every path parameter, query field and body is checked against the owning package's schema before the handler runs, and an identifier is a UUID in its canonical lowercase form.
  A failure answers `400` `invalid_request`.
  Without it, a wrong request would look like a failure of ours. (for API-P4)
- **API-90** Every list takes its next page as `cursor`, and a route that takes a query refuses a field it does not read.
  Without the last, a misspelled `cursor` would silently answer the first page again. (for API-P11)

### Who is asking

Constrained by [authentication](../../docs/system/identity-and-access.md#authentication) and [authorization](../../docs/system/identity-and-access.md#authorization).

- **API-16** Every route needs a verified session unless it is declared public; one that is declared neither way needs one.
  The session is checked before the request's parameters and body are validated. (for API-P1)
- **API-17** The public routes are exactly the health probes, three operations of Better Auth (social sign-in, the GitHub callback and sign-out), Stripe's webhook (API-77) and, in the local entries only, the description (API-82).
  No other path under `/api/auth` reaches the SDK. (for API-P1)
- **API-18** A missing, expired or revoked session answers `401`, and an identity store that cannot be reached `503`.
  An unexpected failure of the lookup never counts as signed in. (for API-P1, API-P4)
- **API-88** When the API would answer the GitHub callback with an error body, for a request over the limit too, it redirects the browser to `/sign-in?error=signin` of the Web application instead ([signing in](../../docs/product/experience/first-contact.md#signing-in)). (for API-P4)
- **API-20** The operation is given only the verified session's user as the actor, and the session is looked up by the cookie header alone.
  An actor named in the body, a header or the query is never read. (for API-P1)
- **API-21** The API authorizes no resource itself: the owning operation does, and the API maps its refusal.
  A resource that the caller may not read and a missing one answer the same `404` body, byte for byte apart from its request id. (for API-P1)
- **API-22** `GET /api/me` returns only the session user's own projection ([AN-22](../../packages/platform/authn/REQUIREMENTS.md#the-projection-of-the-user)), with the tag of the session.
  Without the tag, no page could say under which session it was opened. (for API-P2, API-P3)
- **API-68** The session user can change their own display settings and no one else's ([AN-55, AN-56](../../packages/platform/authn/REQUIREMENTS.md#display-settings)).
  An unknown setting or value answers `400` and changes nothing. (not built) (for API-P7)
- **API-23** Every route that needs a session, except `GET /api/me`, needs exactly one `X-Offscreen-Owner` header with the tag of the session.
  A missing one answers `428` `web_owner_required`, a malformed or repeated one `400` `web_owner_malformed`, and one that is not the verified session's `409` `web_owner_changed`. (for API-P2)
- **API-24** An event stream and an illustration name the tag in the query field `owner` instead, because a browser sends no header for them; the same refusals apply. (for API-P2)
- **API-25** Work that outlives this check, such as an event stream or an answer to staff, looks the session up again before it releases an answer or a notice, and stops when it is no longer the session that opened it. (for API-P1, API-P2)
- **API-99** An event stream whose session has ended closes within a fixed time, also while there is no notice, and gives its place back.
  Without it, pages that were signed out keep the places that others need (API-66). (for API-P2, API-P6)
- **API-100** A sign-out that AuthN refuses for its tag ([AN-94](../../packages/platform/authn/REQUIREMENTS.md)) answers with the codes of API-23.
  Without it, the page would not learn that it is an old one ([WH-23](../../packages/web/http/REQUIREMENTS.md)), and would stay open. (for API-P2)
- **API-26** Before an operation of developer inspection or of staff, the further checks of its owner (allow-list, grant, the story's opt-in) are made on the server ([SP-141](../../packages/domain/story-play/REQUIREMENTS.md#development-inspection), [AD-9](../../packages/domain/admin/REQUIREMENTS.md)).
  A subject that is not granted answers the same `404` as a missing one. (for API-P1, API-P8)
- **API-84** Every request handed to AuthN carries the client address of API-30 in `x-offscreen-client-ip`; a value that the caller sent is discarded. (no reason found)

### How often

Constrained by [admission and bounds](../../docs/system/performance-and-capacity.md#admission-and-bounds). The numbers are under [Bounds](#bounds).

- **API-27** Every story command (API-31) is limited per account and per client address.
  A request over a limit answers `429` `rate_limited` and starts no work. (for API-P6)
- **API-28** Every other route that needs a session is limited per account, and every public route under `/api` per client address.
  The probes are not limited: a refused one would take a healthy process out of service. (for API-P6, API-P12)
- **API-29** A limit holds across all API processes that share the Redis of `REDIS_URL`.
  Without it, and while Redis is unavailable or fails a count, each process keeps the same limits on its own. (for API-P6)
- **API-30** The client address is that of the connection, or the one in `X-Forwarded-For` that was added by the configured number of trusted proxies.
  An address beyond those is ignored; where no proxy is trusted, the header is.
  Without it, a caller could escape a limit by naming another address. (for API-P6)
- **API-85** A limit per client address counts an IPv6 client by its /64 network: all addresses of one network share a count, and two networks never do.
  An IPv4 client is counted by its whole address, also when it is written as an IPv6 one (`::ffff:192.0.2.1`).
  Without it, one connection could use a new address for each request. (for API-P6)

### Story commands

Constrained by [command identity](../../docs/system/data-integrity.md#required-behavior) and [unknown outcomes](../../docs/system/durability-and-recovery.md#required-behavior).

- **API-31** A story command carries the identity that [Story Play](../../packages/domain/story-play/REQUIREMENTS.md#required-behavior) gives it (SP-16, SP-22, SP-41, SP-209): a start the client's key, a choice its story, passage and option, a retry the failed attempt, an illustration its passage.
  It also carries the maximum that the view reported (SP-32).
  The API makes up neither the identity nor the maximum. (for API-P5)
- **API-114** The commands before a story begins are story commands, limited as such (API-27), and carry what [Story Play](../../packages/domain/story-play/REQUIREMENTS.md#the-setup) has them name (SP-364, SP-365, SP-367, SP-368).
  Another setup and the first passage also carry the maximum and answer `202`; a changed Story Prompt and a kept setup start nothing and answer `200`. (not built) (for API-P5, API-P6)
- **API-116** The Story Prompts of SP-383 are read by a route of their own, not with the story view. (not built)
  Without it, every read of a story would carry them, also to somebody who may not play. (for API-P2, API-P7)
- **API-115** A changed Story Prompt is taken under the same conditions as a story start: the size of its body (API-12) and a session cookie before the body is read (API-13). (not built)
  Without it, a prompt that could begin a story could not be changed. (for API-P6, API-P7)
- **API-32** `202` means that the command is stored for good and its consequence may still be open; an identical repeat answers the same step or illustration, also with `202`.
  `200` to a command means that the package that owns the matter has stored the result.
  Each command declares which of the two it answers. (for API-P5)
- **API-33** If starting the stored work fails, or has not succeeded within its deadline, the command still answers `202` with its step or illustration, and one fixed warning without the error's text is logged.
  The command waits for the start at most 4 seconds.
  Story Play's recovery starts the work later ([SP-110, SP-221](../../packages/domain/story-play/REQUIREMENTS.md#required-behavior)). (for API-P5)
- **API-106** The story routes' Story Play is given the API's logger, so that what its packages log ([SP-344](../../packages/domain/story-play/REQUIREMENTS.md)) is a record of the API. (for API-P10)

### Membership

Constrained by [customer payments](../../docs/system/financial-integrity.md#required-behavior). [Billing](../../packages/commerce/billing/REQUIREMENTS.md) owns the operations.

- **API-75** The billing routes exist only where the billing settings are given ([BIL-1](../../packages/commerce/billing/REQUIREMENTS.md)); otherwise they answer `404` `not_available`.
  A key that is not a test-mode key refuses the start.
  Without the first, the membership page could not say that there is no membership here. (for API-P7, API-P9)
- **API-76** The membership's view and its refresh answer with the view, checkout and portal with the address of Stripe's page, always for the session's user.
  They take no body, and no field names an account, a price or a customer. (for API-P1, API-P7)
- **API-97** The answer to a refresh says whether Stripe confirmed the membership ([the membership page](../../docs/product/experience/membership.md#required-behavior), [BIL-112](../../packages/commerce/billing/REQUIREMENTS.md#best-effort)).
  Without it, a state from before looks as if it had just been confirmed. (for API-P4)

### News from the payment service

Constrained by [effect identity](../../docs/system/data-integrity.md#required-behavior) and [customer payments](../../docs/system/financial-integrity.md#required-behavior). Stripe is the one provider.

- **API-77** `POST /api/billing/webhook` needs no session, owner tag or `Origin`, and hands the bytes of its body, as they arrived, with the `Stripe-Signature` header to Billing.
  Without the exact bytes, every delivery would be refused, and a payment would show only after a refresh or the repair. (for API-P5)
- **API-70** The signature of a delivery is checked before anything in it is used ([BIL-11](../../packages/commerce/billing/REQUIREMENTS.md#receiving-events)).
  If it is missing or invalid, or the event is a live-mode one, the delivery answers `400` with `invalid_signature` or `livemode_refused`, and no event is stored.
  Without it, a stranger could fill the store with false events and make us ask Stripe about each. (for API-P1)
- **API-71** A delivery answers `200` only once its event is stored for good, one record for each event of Stripe; a repeated delivery answers the same and adds none ([BIL-13, BIL-80](../../packages/commerce/billing/REQUIREMENTS.md#receiving-events)).
  If the event cannot be stored, the answer is `500`, so that Stripe delivers it again. (for API-P5)
- **API-92** An accepted event is processed only after the answer was sent, so that processing never delays or changes it.
  If processing fails, one fixed warning is logged, and the event stays stored for the repair ([BIL-114](../../packages/commerce/billing/REQUIREMENTS.md)).
  Without it, Stripe would take a slow answer for a lost one. (for API-P5)

### Answers

Constrained by [what a response carries](../../docs/system/privacy-and-data-lifecycle.md#what-a-response-carries).

- **API-34** A success body carries only the fields of the route's public response schema; what else an operation returns, such as the kind of its result, is not sent. (for API-P3)
- **API-35** Every response under `/api` carries `Cache-Control` with `no-store`; a route may add `private`.
  The one exception is API-111. (for API-P3)
- **API-36** Every response carries `X-Content-Type-Options: nosniff`.
  Without it, one mistake in an answer would be enough to run somebody's text as a page of ours. (for API-P2)
- **API-93** No response carries `X-Powered-By`. (no reason found)
- **API-101** Every response carries a `Content-Security-Policy` that forbids other origins to frame it. (no reason found)
- **API-37** No response carries CORS headers: the API serves only its own Web origin.
  Without it, a page at another address of our own domain could read a signed-in person's answers. (for API-P2)
- **API-79** An illustration that is shown answers with its stored bytes and the content type that Story Play read ([SP-217](../../packages/domain/story-play/REQUIREMENTS.md#required-behavior)). (for API-P7)
- **API-111** A shown illustration's `200` and `304` carry `Cache-Control: private, no-cache` and an `ETag` of the digest that Story Play read, not `no-store`.
  Without it, a picture that the browser already has would be read from storage and sent again at every view. (for API-P3, API-P7)
- **API-112** When `If-None-Match` names that tag, as HTTP compares it ([RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html#name-if-none-match)), the answer is `304` without the stored image being read. (for API-P7)
- **API-113** A refused request for an illustration is checked and answered the same with `If-None-Match` as without it, with `no-store` and no `ETag`. (for API-P3)
- **API-87** While the stored image cannot be read for now ([SP-240](../../packages/domain/story-play/REQUIREMENTS.md#required-behavior)), its route answers `503` `unavailable`, never `404`. (for API-P4)

The kept picture is the one cache of this set, in the reader's browser and in no shared one.
Its key is the picture's address, and the browser chooses how long it keeps it and how much.
It is never used unasked, so it is never older than the server's answer, and nothing has to remove it.

### Event streams

Constrained by [authorization](../../docs/system/identity-and-access.md#authorization) and [progress hints](../../docs/system/data-integrity.md#required-behavior).

- **API-38** A message on a participant's stream is Story Play's notice as it is: it names the story and nothing else ([SP-100](../../packages/domain/story-play/REQUIREMENTS.md#required-behavior)). (for API-P3, API-P7)
- **API-39** A stream that cannot be opened is refused before its first byte, also while the API is stopping.
  If its source fails later, it ends, and nothing of the failure is sent. (for API-P3, API-P4)
- **API-40** The first message on a developer's stream is `ready`: no heartbeat, no preview and no word that a preview is refused comes before it.
  Without it, the workbench would take the stream for one of another story ([SWB-7](../../packages/web/story-workbench/REQUIREMENTS.md)). (for API-P8)
- **API-103** While a developer's stream is open, it sends a heartbeat at a fixed interval.
  Without it, the workbench would take a quiet stream for a lost one and hide what it shows ([SWB-8](../../packages/web/story-workbench/REQUIREMENTS.md)). (for API-P8)

### Refusals

Constrained by [trust boundaries](../../docs/system/security-boundaries.md#trust-boundaries). The codes are under [Errors](#errors).

- **API-41** Every error response under `/api` is an RFC 9457 problem (`application/problem+json`) with `type`, `title`, `status` and a stable `code` from the closed table of [Errors](#errors), whatever code the owning package uses inside.
  That includes refusals before a route is found and those of the authentication routes. (for API-P4)
- **API-42** An error body carries nothing from the exception, the input, a library, the database or a provider.
  Its only other fields are `requestId` and, where the refusal has one, `maximum`. (for API-P3)
- **API-43** A thrown value that the API cannot classify answers `500` `internal_error`.
  Each `5xx`, also one that the redirect of API-88 replaces, writes one record with only its code, its status and the request id. (for API-P4, API-P10)
- **API-102** When no database connection can be had, free in time or new ([DB-81](../../packages/foundation/db/REQUIREMENTS.md#errors)), the answer is `503` `unavailable`, and does not say that nothing was done.
  Without it, a person is told of a failure where trying again later is right. (for API-P4)
- **API-104** When a package reports that it cannot say whether a change was stored here, the answer is `503` `outcome_unknown`; for a request to Stripe it is `retry_later` ([Errors](#errors)). (for API-P5)
- **API-44** If something fails after the response has begun, the response ends without a word about it. (for API-P3)
- **API-45** A `429`, a `content_busy` and a `retry_later` carry `Retry-After`, of at least one second. (for API-P4)
- **API-46** No refusal of a command invites a client to send it under a new identity or another session, and only one that says `Nothing` under [Errors](#errors) proves that this sending did nothing.
  After an unknown outcome the client reads the same operation. (inspection) (for API-P5)

### What is recorded

Constrained by [telemetry](../../docs/system/observability-and-operability.md#telemetry).

- **API-47** Each request gets an id that the server makes, and every response carries it as `X-Request-Id`.
  One that the caller sent is never used. (for API-P10)
- **API-48** Each request writes one record when its response finishes or its connection closes: the id, method, status, duration, and the route when it has one, which does not mean that its handler ran.
  A completed `5xx` is an error; a request that the client left is `request aborted`, at info. (for API-P10)
- **API-49** Each request records one duration, in seconds, when its response finishes or its connection closes, whether or not it is logged, and says whether it completed or was aborted. (for API-P10)
- **API-50** The route in a record is the template that the framework matched, from a fixed list that holds every route of API-80, never anything made from the address.
  It is absent for an unmatched address, an unlisted route, and a refusal before routing.
  Without it, a record would hold ids from addresses. (for API-P3, API-P10)
- **API-51** In development only, each request gets one server span, which joins the W3C `traceparent` that the request carries; only Web's server sets that one ([WEB-41, WEB-55](../web/REQUIREMENTS.md), [WL-15](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior)).
  `tracestate` and `baggage` are never read. (for API-P3, API-P10)
- **API-91** The session check and each command that can spend get one child span of the request's span, whose outcome is `returned` or `threw`; `returned` is not success. (for API-P10)
- **API-69** In development, when a request starts a durable execution, the execution carries the request's `traceparent`, so that the Worker continues the same trace ([WRK-42, WRK-59](../worker/REQUIREMENTS.md#required-behavior)).
  It carries nothing else, only while the request's span is recorded, and no span is made for the start. (for API-P10)
- **API-52** In development, a log record written while a request is handled carries the ids of that request's trace and span. (for API-P10)
- **API-53** The database pools report their state from the moment they open until they close: the runtime pool from the start, the staff pool once its login is accepted. (for API-P10)

### Health

Constrained by [health](../../docs/system/observability-and-operability.md#health). That nobody outside reaches the probes is the release's ([WL-14](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior)).

- **API-54** Liveness is served outside `/api` and answers from the process alone, without asking anything else.
  Without it, an outage of the database would restart every process. (for API-P12)
- **API-55** Readiness is served outside `/api` and asks only the database, within the deadline of its probe ([Db](../../packages/foundation/db/REQUIREMENTS.md)): it is not ready while that fails, and ready again once it passes.
  Redis and telemetry never change it. (for API-P12)

### Start and stop

Constrained by [durability and recovery](../../docs/system/durability-and-recovery.md#required-behavior). A pod leaves the routing before it gets the signal ([WL-16](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior)).

- **API-57** When a stop begins (`SIGTERM` or `SIGINT`), readiness answers not ready from then on, and the listener takes no more connections.
  This holds from the moment the process reports that it listens. (for API-P12)
- **API-58** Then the admitted requests and the admitted work of sign-in, of staff and on Stripe's events (API-92) are finished, and new work of sign-in answers `503`.
  Only after that do the database pools close, and telemetry is sent last. (for API-P12)
- **API-83** A stop and a failed start close Redis, the object storage and Temporal; closing them again changes nothing.
  Without it, the process of a failed start would never end. (for API-P9)
- **API-59** A failed start writes one record under a fixed text, closes whatever it had opened, sends its telemetry and exits nonzero. (for API-P9)
- **API-95** That record also names the cause: the invalid settings of every group by name, or else what could not be opened or read, with the system's code for it.
  It holds no value of a setting, nothing that a file holds and no text of a foreign error. (for API-P9)
- **API-117** Of several malformed settings of Stripe or of object storage, that record names every one. (not built) (for API-P9)
- **API-96** While Redis has not answered yet, or has fallen silent, no failed start and no stop waits for it: a failed start still exits, and a stop still ends with the admitted work.
  Without it, a start that failed looks as if it were still going on. (for API-P9, API-P12)
- **API-60** An unhandled rejection or an uncaught exception writes one fixed record and ends the process with a nonzero exit; nothing is restarted inside the process.
  Without it, a process that is damaged would go on answering. (for API-P12)
- **API-105** Each report of a Redis connection ([CA-9, CA-60](../../packages/foundation/cache/REQUIREMENTS.md#outage-report)) writes one record, under a fixed text that names the connection, with the reported word and nothing else of the trouble.
  Without it, an operator could not tell what failed, or that it is over. (for API-P10)

### Compatibility and description

Constrained by [rollout](../../docs/system/compatibility-and-delivery.md#rollout) and [development and release separation](../../docs/system/security-boundaries.md#development-and-release-separation).

- **API-61** During a rollout the API accepts every request that the Web release before sends.
  A field or a route is removed only when no released Web version uses it. (inspection) (for API-P11)
- **API-80** One OpenAPI document, generated from what the routes declare, holds every route of any deployment and the three sign-in operations: its purpose, area, parameters, body, each success answer with status and shape, every refusal code by status, and whether it needs a session and the owner tag.
  A route that leaves one out fails the tests. (for API-P11)
- **API-81** The document of the current source is kept in [`openapi.json`](openapi.json); a copy that differs fails the tests.
  Without it, a changed route would be easily missed in review. (for API-P11)
- **API-82** Only the local entries serve the document, as a page at `/api/docs` and as JSON at `/api/docs/json`, for the routes of that process and without a session, because it holds nobody's data.
  The release does not contain them: both answer `404` `not_available`.
  A route tried from the page is an ordinary request. (for API-P8, API-P11)
- **API-72** `@offscreen/api/app` exports at runtime exactly `SERVER_TIMEOUTS` and `createApp`, and `@offscreen/api/config` exactly `readConfig`, `readInspectionConfig`, `readPreviewSubscriberUrl` and `readStoryConfig`. (no reason found)

## Services

Four services ([what this section is](../../.agents/rules/service-structure.md#the-service-list)). None is product logic: that is the packages'. Everything that answers a request is one of Nest's own parts (controller, guard, filter, pipe, middleware), not a service.

| Service               | Responsible for                                                                                                                         | Statements                                                                | May call                                   | Not its job                                                   |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------- |
| `ApiHostService`      | The process's life: opens what the application needs, listens, drains on a signal, and closes everything after a failed start           | API-5, API-57 to API-60, API-65, API-95, API-117                          | `StoryRuntimeService`, `LocalAdminService` | What a request is answered                                    |
| `StoryRuntimeService` | Opens and closes what the story routes need: starter release, Temporal client, object storage, hint and preview subscribers, Story Play | API-4, API-33, API-69, API-74, API-83, API-94, API-96, API-106 to API-110 | none                                       | Any story rule                                                |
| `LocalAdminService`   | Whether this local process may serve staff routes, and the staff pool and operations it then opens                                      | API-67                                                                    | none                                       | Grants, audit and staff reads (Admin)                         |
| `SessionCheckService` | Who a request's session is, and whether that session still stands later                                                                 | API-18, API-20, API-25                                                    | none                                       | Refusing a request (`AuthGuard`) or issuing a session (Authn) |

`ApiHostService` has six dependencies: beside the story runtime, the logger and the telemetry flush, which every process host needs, it is given the process's end, Redis and the host's TLS files. Each is one outside system this process alone opens or ends, and opening and closing them in order is this service's whole job. `LocalAdminService` is not among them: the one entry that has it passes its `open` when it starts, so the release build does not contain it.

The other statements are carried by Nest's parts, by the settings in `config/`, or by the application as a whole.

## Files

Paths are relative to `src/`. Nest's parts keep Nest's suffixes; `app.ts`, `main.ts`, `*-main.ts` and `start-*.ts` only compose or start.

| Folder                 | Holds                                                                                                                                                                                  | May import from                                                                                                          |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `./`                   | The entries, the startup and the application's composition. Only `dev-main.ts` and `admin-dev-main.ts` load `host/local-inspection.module.ts`, and only the latter `host/local-admin/` | every folder                                                                                                             |
| `config/`              | The settings and their refusal                                                                                                                                                         | none                                                                                                                     |
| `host/`                | The process's life and its connections                                                                                                                                                 | `./`, `config/`, `host/story-runtime/`, `modules/admin/`, `modules/auth/`, `modules/dev-stories/`, `modules/story-play/` |
| `host/story-runtime/`  | The connections of the story routes                                                                                                                                                    | `config/`, `modules/story-play/`                                                                                         |
| `host/local-admin/`    | The start of the local staff routes                                                                                                                                                    | `config/`, `modules/admin/`                                                                                              |
| `http/`                | What every request passes before a controller, and its order                                                                                                                           | `http/problems/`, `http/limits/`, `modules/auth/`                                                                        |
| `http/problems/`       | Error answers and the closed refusal table                                                                                                                                             | none                                                                                                                     |
| `http/limits/`         | Rate limits                                                                                                                                                                            | `http/problems/`                                                                                                         |
| `observation/`         | What is logged, measured and traced of a request                                                                                                                                       | none                                                                                                                     |
| `health/`              | The probes                                                                                                                                                                             | `host/`, `modules/auth/`, `openapi/`                                                                                     |
| `openapi/`             | The API's description of itself                                                                                                                                                        | `http/problems/`                                                                                                         |
| `modules/auth/`        | The session of every request, and the raw Better Auth routes                                                                                                                           | `http/problems/`, `observation/`, `openapi/`                                                                             |
| `modules/admin/`       | The local staff routes                                                                                                                                                                 | `http/`, `http/problems/`, `modules/auth/`, `openapi/`                                                                   |
| `modules/billing/`     | The billing routes and Stripe's webhook                                                                                                                                                | `http/problems/`, `modules/auth/`, `openapi/`                                                                            |
| `modules/collections/` | The catalogue and document routes                                                                                                                                                      | `host/`, `http/`, `http/problems/`, `modules/auth/`, `openapi/`                                                          |
| `modules/story-play/`  | The story routes and the player's event stream                                                                                                                                         | `http/`, `http/problems/`, `http/limits/`, `modules/auth/`, `observation/`, `openapi/`                                   |
| `modules/stories/`     | The starter and storyteller catalogue                                                                                                                                                  | `host/`, `http/`, `http/problems/`, `modules/auth/`, `modules/story-play/`, `openapi/`                                   |
| `modules/dev-stories/` | The local inspection routes and stream                                                                                                                                                 | `http/`, `http/problems/`, `modules/auth/`, `modules/story-play/`, `openapi/`                                            |

| File                                                  | Its job                                                                                                                                                                                         | Must not hold                                                                 |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `main.ts`                                             | The release entry                                                                                                                                                                               | Any logic                                                                     |
| `dev-main.ts`                                         | The local entry: the startup with the inspection routes                                                                                                                                         | The staff routes (`admin-dev-main.ts`)                                        |
| `admin-dev-main.ts`                                   | The local entry with the inspection and the staff routes                                                                                                                                        | The checks of a local staff start (`host/local-admin/local-admin.service.ts`) |
| `start-release-api.ts`                                | Refuses an inspection setting before anything is imported, then starts (API-2)                                                                                                                  | A static import of the startup                                                |
| `start-api.ts`                                        | The one startup: telemetry first, then the host, loaded afterwards so that telemetry's hooks see Pino and Nest; the record of a failed start when telemetry's own settings are refused (API-95) | A static import of either                                                     |
| `app.ts`                                              | `createApp`: the Express server, the Nest application and the request pipeline, and the server timeouts (API-64, API-72)                                                                        | Opening a connection (`host/api-host.service.ts`)                             |
| `app.module.ts`                                       | The root module: the capabilities this process serves, the global guards in their order and the shutdown hooks                                                                                  | Any route                                                                     |
| `config/env.schema.ts`                                | The shape of the process's and the story routes' settings (API-5 to API-7)                                                                                                                      | Reading or refusing them (`config/env.rules.ts`)                              |
| `config/env.rules.ts`                                 | Reads each group of settings, or refuses startup with names only (API-5 to API-7, API-72)                                                                                                       | TLS files (`config/host-tls.client.ts`)                                       |
| `config/refused-settings.rules.ts`                    | Asks every reader of settings what it refuses, and answers with the names (API-95)                                                                                                              | A rule for a setting: that is its reader's                                    |
| `config/env-check.rules.ts`                           | The single checks behind the readers: a shape, a retired setting, the story settings and their Redis (API-5, API-6)                                                                             | A reader of a whole group (`config/env.rules.ts`)                             |
| `config/host-tls.client.ts`                           | Reads the local TLS pair from private files and refuses an unusable one (API-9)                                                                                                                 | Any other setting                                                             |
| `host/api-host.service.ts`                            | `ApiHostService`: opens, listens, drains within the deadline, closes after a failure, and flushes telemetry last (API-58)                                                                       | How a story connection opens (`host/story-runtime/`)                          |
| `host/startup.errors.ts`                              | `CannotOpenError`: what a start could not open or read (API-95)                                                                                                                                 | The record of it (`host/api-host.service.ts`)                                 |
| `host/process-end.client.ts`                          | The process's signals, fatal errors and exit once output was written (API-60)                                                                                                                   | What a stop does (`host/api-host.service.ts`)                                 |
| `host/connection-drain.state.ts`                      | The server's open connections, closed as their last response ends (API-58, API-65)                                                                                                              | The deadline (`host/api-host.service.ts`)                                     |
| `host/host.providers.ts`                              | The tokens of the process's own parts: database, Redis and staff parts                                                                                                                          | Opening them                                                                  |
| `host/database.providers.ts`                          | The shutdown hook that waits for admitted work, then closes the staff pool and the database (API-58)                                                                                            | Opening the database                                                          |
| `host/redis.client.ts`                                | Opens the process's one optional Redis client, closes it, and the hook that does so (API-29)                                                                                                    | What is stored in it                                                          |
| `host/local-inspection.module.ts`                     | Registers the inspection routes in `development-poc` only (API-3)                                                                                                                               | The routes (`modules/dev-stories/`)                                           |
| `host/story-runtime/story-runtime.service.ts`         | `StoryRuntimeService`: opens the connections in order and closes them once                                                                                                                      | Its settings (`config/env.rules.ts`)                                          |
| `host/story-runtime/story-hints.client.ts`            | The hint publisher and the hint and preview subscribers, best effort (API-74, API-94)                                                                                                           | Who receives a notice                                                         |
| `host/story-runtime/execution-trace.client.ts`        | `ExecutionTraceClient`: the Temporal interceptor that carries a recorded request's `traceparent` (API-69)                                                                                       | A span of its own                                                             |
| `host/local-admin/local-admin.service.ts`             | `LocalAdminService`: checks deployment, address, profile and both logins, then opens the staff pool; an open pool is closed on refusal (API-67)                                                 | Reading files (`host/local-admin/checkout-files.client.ts`)                   |
| `host/local-admin/checkout-files.client.ts`           | Reads this checkout's path, profile and grant file                                                                                                                                              | What they must say                                                            |
| `http/request-pipeline.module.ts`                     | Mounts the middleware, body parsers, authentication routes, filter and prefix in their one order (API-10 to API-13, API-35, API-36)                                                             | What one of them does                                                         |
| `http/request-id.middleware.ts`                       | Gives the request its id (API-47); a function, for it needs nothing                                                                                                                             | Logging it                                                                    |
| `http/origin.middleware.ts`                           | `OriginMiddleware`: no `HEAD` alias, the trusted client address, `no-store`, and the origin of a change (API-10, API-11, API-30, API-35, API-84)                                                | Better Auth's own origin check                                                |
| `http/session-cookie.middleware.ts`                   | `SessionCookieMiddleware`: refuses a story start without a session cookie before its body is read (API-13)                                                                                      | Verifying the session (`modules/auth/auth.guard.ts`)                          |
| `http/json-body.middleware.ts`                        | `JsonBodyMiddleware`: only `application/json` on a JSON route (API-12)                                                                                                                          | The size limits (`http/request-pipeline.module.ts`)                           |
| `http/validation.pipe.ts`                             | Nest's schema pipes and the UUID parameter (API-14)                                                                                                                                             | A route's schema                                                              |
| `http/omit.mapper.ts`                                 | A copy of a value without one member (API-34)                                                                                                                                                   | Anything else                                                                 |
| `http/problems/problem-details.filter.ts`             | `ProblemDetailsFilter`: every `/api` exception through the renderer (API-41)                                                                                                                    | Classifying it                                                                |
| `http/problems/problem.client.ts`                     | `ProblemClient`: the Problem Details answer, the callback's redirect and the one record of a failure (API-41 to API-45, API-88)                                                                 | Which problem it is (`http/problems/problem.rules.ts`)                        |
| `http/problems/problem.rules.ts`                      | Which refusal a thrown value is, read from its code and status only (API-42, API-43, API-102)                                                                                                   | A message of the error                                                        |
| `http/problems/refusal.rules.ts`                      | The closed table of refusal codes, their status and `Retry-After`, with Story Play's codes as it publishes them (API-41, API-45, API-100)                                                       | A refusal of one capability                                                   |
| `http/problems/refusal.errors.ts`                     | `RefusalError`, what a handler throws for an expected refusal                                                                                                                                   | The status                                                                    |
| `http/limits/rate-limit.guard.ts`                     | `RateLimitGuard` with `Retry-After`, and the decorator that marks a route that starts Storyteller work (API-27, API-45)                                                                         | The numbers                                                                   |
| `http/limits/rate-limit.rules.ts`                     | The limits, which requests each counts and by whom (API-27, API-28, API-85)                                                                                                                     | Counting                                                                      |
| `http/limits/rate-limit.module.ts`                    | Nest's throttler with these limits over the shared storage                                                                                                                                      | The limits, and whom they count                                               |
| `http/limits/auth-rate-limit.middleware.ts`           | `AuthRateLimitMiddleware`: the per-address limit of the raw authentication routes (API-28)                                                                                                      | The other routes' limits                                                      |
| `http/limits/rate-limit-storage.client.ts`            | `SharedRateLimitStorage`: counts in Redis, or in this process while Redis fails (API-29)                                                                                                        | The limits                                                                    |
| `observation/request-log.middleware.ts`               | One terminal record of each request (API-48)                                                                                                                                                    | The description of the request                                                |
| `observation/request-metrics.middleware.ts`           | `RequestMetricsMiddleware`: one duration and one span of each request (API-49, API-51)                                                                                                          | The description of the request                                                |
| `observation/request-span.client.ts`                  | Starts, carries and ends a request's span; a failure never reaches the response (API-51, API-63)                                                                                                | The duration                                                                  |
| `observation/request-outcome.rules.ts`                | The listed routes, and a request's method, route, status and outcome as every signal names them (API-50)                                                                                        | Recording them                                                                |
| `observation/span-admission.rules.ts`                 | Which spans may leave the process (API-62)                                                                                                                                                      | Making them                                                                   |
| `observation/operation-trace.client.ts`               | `OperationTraceClient`: a child span around a named operation (API-91, API-63)                                                                                                                  | What the operation answered                                                   |
| `observation/operation-trace.types.ts`                | The scope and the names of the operation spans                                                                                                                                                  | An import: it is loaded before telemetry starts                               |
| `observation/nest-log.client.ts`                      | `NestLogger`: Nest's diagnostics as fixed records (API-62)                                                                                                                                      | Their text                                                                    |
| `observation/telemetry-options.mapper.ts`             | The process's telemetry options from its settings                                                                                                                                               | Starting telemetry (`start-api.ts`)                                           |
| `health/health.controller.ts`                         | The two probes (API-54, API-55)                                                                                                                                                                 | Any dependency but the database                                               |
| `health/health.module.ts`                             | Registers the probes                                                                                                                                                                            | The probes' answers                                                           |
| `openapi/route-description.mapper.ts`                 | `DescribeRoute` and `DescribeMedia`: what a route is for, answers and refuses, stated on its handler (API-80)                                                                                   | Its parameters, which their own schemas describe                              |
| `openapi/openapi-document.mapper.ts`                  | Completes the generated document: the refusals every route of a kind shares, each status as Problem Details, and readable identifiers (API-80)                                                  | A refusal only one route has (its `DescribeRoute`)                            |
| `openapi/auth-routes.schema.ts`                       | The entry of the three authentication operations, which no controller declares (API-80)                                                                                                         | Their handling (`modules/auth/auth-routes.module.ts`)                         |
| `openapi/openapi-document.client.ts`                  | `OpenApiDocumentClient`: generates the document of an application and serves the page over it (API-80, API-82)                                                                                  | When it is served (the local entries)                                         |
| `modules/auth/session-check.service.ts`               | `SessionCheckService`: looks a session up with the cookie alone, and rechecks it for work that outlives the guard (API-18, API-20, API-25)                                                      | Refusing a request (`modules/auth/auth.guard.ts`)                             |
| `modules/auth/auth.guard.ts`                          | `AuthGuard`: every route needs a session unless marked `Public` (API-16)                                                                                                                        | Looking the session up                                                        |
| `modules/auth/owner-tag.guard.ts`                     | The owner tag, by header or query (API-23, API-24)                                                                                                                                              | Verifying the session                                                         |
| `modules/auth/auth-operations.state.ts`               | `AuthOperations`: the admitted database and provider work of this process (API-58)                                                                                                              | The work itself                                                               |
| `modules/auth/auth-operations.module.ts`              | Its one instance for the whole application                                                                                                                                                      | Anything else                                                                 |
| `modules/auth/auth-routes.module.ts`                  | Mounts the three Better Auth operations by exact method and path, their refusals through the renderer (API-17, API-41, API-100)                                                                 | Any other path of the SDK                                                     |
| `modules/auth/auth.module.ts`                         | The module that provides and exports the guards and `SessionCheckService`                                                                                                                       | Session issuance (Authn)                                                      |
| `modules/auth/identity.controller.ts`                 | `GET /api/me` (API-22)                                                                                                                                                                          | Looking the session up (`modules/auth/session-check.service.ts`)              |
| `modules/admin/admin.module.ts`                       | Registers the staff routes with the operations it is given                                                                                                                                      | Opening the staff pool (`host/local-admin/`)                                  |
| `modules/billing/billing.module.ts`                   | Registers the billing routes and the webhook                                                                                                                                                    | Creating the billing services (`app.ts`)                                      |
| `modules/collections/collections.module.ts`           | Registers the catalogue routes and creates their operations                                                                                                                                     | A route                                                                       |
| `modules/story-play/story-play.module.ts`             | Registers the story routes with what the process supplies                                                                                                                                       | Opening them (`host/story-runtime/`)                                          |
| `modules/stories/stories.module.ts`                   | Registers the starter and storyteller catalogue                                                                                                                                                 | A story route (`modules/story-play/`)                                         |
| `modules/dev-stories/dev-stories.module.ts`           | Registers the inspection routes                                                                                                                                                                 | When they exist (`host/local-inspection.module.ts`)                           |
| `modules/billing/billing.providers.ts`                | The token and type of what the billing routes are given                                                                                                                                         | Creating it (`app.ts`)                                                        |
| `modules/collections/collections.providers.ts`        | The token and type of the catalogue operations                                                                                                                                                  | Creating them (`modules/collections/collections.module.ts`)                   |
| `modules/story-play/story-play.providers.ts`          | The tokens and types of what the process supplies to the story and inspection routes, and the hook that closes it after the drain                                                               | Opening it (`host/story-runtime/story-runtime.service.ts`)                    |
| `modules/dev-stories/dev-stories.providers.ts`        | The token of the development inspection                                                                                                                                                         | Its type (`modules/story-play/story-play.providers.ts`)                       |
| `modules/admin/admin.controller.ts`                   | The staff routes: accounts, usage, spending, allowance and freezes (API-1)                                                                                                                      | Grants and audit (Admin)                                                      |
| `modules/billing/billing.controller.ts`               | Checkout, portal and refresh of the signed-in account (API-76, API-97)                                                                                                                          | The webhook (`modules/billing/billing-webhook.controller.ts`)                 |
| `modules/billing/billing-webhook.controller.ts`       | Stripe's signed webhook: stored, answered, then processed (API-58, API-77, API-92)                                                                                                              | A session check: its signature authenticates it                               |
| `modules/collections/collections.controller.ts`       | The ordinary catalogue and the exact-edition preview (API-1)                                                                                                                                    | Which documents a reader may see (Document Collections)                       |
| `modules/story-play/story-play.controller.ts`         | The commands: start with its offer and state, choice, retry and illustration request (API-31 to API-34)                                                                                         | Reading a story (`modules/story-play/story-reading.controller.ts`)            |
| `modules/story-play/story-reading.controller.ts`      | A user's stories, one story, its passages (API-31, API-34)                                                                                                                                      | A passage's documents (`modules/story-play/story-library.controller.ts`)      |
| `modules/story-play/story-library.controller.ts`      | The documents of one passage: the list, a text and its history (API-1)                                                                                                                          | A command of one story (`modules/story-play/story-play.controller.ts`)        |
| `modules/story-play/story-events.controller.ts`       | The player's event stream (API-38, API-39)                                                                                                                                                      | Pacing it (`modules/story-play/event-stream.state.ts`)                        |
| `modules/story-play/story-illustration.controller.ts` | An illustration's bytes (API-1)                                                                                                                                                                 | The state of its generation (`modules/story-play/story-play.controller.ts`)   |
| `modules/stories/catalogue.controller.ts`             | The starters and storytellers a new story can choose (API-1)                                                                                                                                    | Starting the story (`modules/story-play/story-play.controller.ts`)            |
| `modules/dev-stories/dev-inspection.controller.ts`    | The inspection reads of an admitted developer (API-40)                                                                                                                                          | The stream (`modules/dev-stories/dev-events.controller.ts`)                   |
| `modules/dev-stories/dev-events.controller.ts`        | The developer's event stream with previews (API-40)                                                                                                                                             | Making its frames (`modules/dev-stories/dev-frames.state.ts`)                 |
| `modules/story-play/story-play.schema.ts`             | The path and query shapes the story routes share                                                                                                                                                | A body, which is Story Play's                                                 |
| `modules/story-play/refusal.mapper.ts`                | Story Play itself, or a result of it, as its value or the refusal to throw                                                                                                                      | The refusal's status                                                          |
| `modules/story-play/event-stream.state.ts`            | One open event stream: paced by the socket, ended when its session no longer stands or the drain begins (API-25, API-38, API-39, API-65, API-99)                                                | What the events are                                                           |
| `modules/story-play/event-stream-drain.state.ts`      | `EventStreamDrain`: the signal that the drain has begun, for every open event stream (API-65)                                                                                                   | Ending a stream (`modules/story-play/event-stream.state.ts`)                  |
| `modules/story-play/event-stream-drain.module.ts`     | Its one instance for the whole application                                                                                                                                                      | Anything else                                                                 |
| `modules/dev-stories/dev-frames.state.ts`             | The frames of one developer stream: heartbeats, sources in arrival order, previews (API-40, API-103)                                                                                            | Who may see them                                                              |

## Owned data

| Data                                                   | Kept until                     | Erased by        | Statements       |
| ------------------------------------------------------ | ------------------------------ | ---------------- | ---------------- |
| The counts of the limits, keys `rate:` in shared Redis | Their window ends, one minute  | Redis, by expiry | API-27 to API-29 |
| The same counts in a process, while Redis is not there | The window or the process ends | The process      | API-29           |

## Invariants

- **API-62** Logs, metrics and spans of requests, and the framework's own records, never carry the address, query, headers, body, cookies, user identifiers, or the message or stack of an exception ([no private content in telemetry](../../docs/system/privacy-and-data-lifecycle.md#invariants)).
  A span of another kind than those of API-51 and API-91 never leaves the process. (for API-P3)
- **API-63** A failure of telemetry (meter, tracer, exporter) never changes a response, and never repeats, alters or ends an operation ([telemetry never changes an outcome](../../docs/system/observability-and-operability.md#invariants)). (for API-P10)

## Bounds

- **API-64** **Limit:** a connection that has not delivered its headers within the headers timeout, or its whole request within the request timeout, is closed, and no operation is called.
  The answer of an event stream is not bounded by either. (for API-P6)
- **API-65** **Limit:** a stop ends within the drain deadline.
  Open event streams end when it begins, without a payload.
  Work that still runs at the deadline is abandoned, its outcome left to the recovery of its owner, and the process exits nonzero. (for API-P12)
- **API-66** **Limit:** when [Story Play](../../packages/domain/story-play/REQUIREMENTS.md) refuses a participant's stream at its limit per process, per user, or per user and story, the API answers `429` `rate_limited` before any byte of the stream. (for API-P4, API-P6)

| Policy value                                                                                                                                                | Value                                       | Serves          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | --------------- |
| Body of a story start, so that the longest prompts fit in any script and fully escaped: [`request-pipeline.module.ts`](src/http/request-pipeline.module.ts) | 256 KiB                                     | API-12          |
| Raw body of Stripe's webhook: [`request-pipeline.module.ts`](src/http/request-pipeline.module.ts)                                                           | 256 KiB                                     | API-12          |
| Any other body: the same file and [`auth-routes.module.ts`](src/modules/auth/auth-routes.module.ts)                                                         | 64 KiB                                      | API-12          |
| `RATE_LIMITS` in [`rate-limit.rules.ts`](src/http/limits/rate-limit.rules.ts), per minute: each route                                                       | 300                                         | API-28          |
| `RATE_LIMITS`: story work                                                                                                                                   | 20 an account, 60 an address                | API-27          |
| `RATE_LIMITS`: each authentication operation                                                                                                                | 30 an address                               | API-28          |
| `SERVER_TIMEOUTS` in [`app.ts`](src/app.ts)                                                                                                                 | Headers 10 s, request 30 s, keep-alive 65 s | API-64          |
| `DRAIN_DEADLINE_MS` in [`api-host.service.ts`](src/host/api-host.service.ts)                                                                                | 20 s, within a grace period of 30 s         | API-65          |
| `HEARTBEAT_MS` in [`dev-frames.state.ts`](src/modules/dev-stories/dev-frames.state.ts)                                                                      | 15 s                                        | API-103         |
| `SESSION_CHECK_MS` in [`event-stream.state.ts`](src/modules/story-play/event-stream.state.ts): time between two looks at the session of an open stream      | 15 s                                        | API-99          |
| `START_DEADLINE_MS` in [`story-runtime.service.ts`](src/host/story-runtime/story-runtime.service.ts): one start of a passage or a picture                   | 2 s                                         | API-33          |
| `REACH_DEADLINE_MS` in the same file: the look at Temporal when the API starts                                                                              | 5 s                                         | API-108         |
| `RECONNECT_WAIT_MS` in the same file: the longest wait between two tries to connect to Temporal                                                             | 5 s                                         | API-110         |
| `RETRY_WAIT_MS` in the same file: the longest pause before a call that failed is tried again                                                                | 1 s                                         | API-33, API-108 |
| `API_TRUSTED_PROXY_HOPS`                                                                                                                                    | 1 in release (the Gateway), else 0          | API-30          |

## Best effort

- **API-94** While Redis cannot be reached, for notices or for previews, the API starts, and every route answers under the limits of API-29.
  The notices and previews of that time are lost; a page learns of a change with its next read ([SP-180](../../packages/domain/story-play/REQUIREMENTS.md#best-effort)). (for API-P7)
- **API-107** While Temporal cannot be reached or does not answer, the API starts, people are let in and read their stories, and a choice is received.
  The command answers as API-33 says. (for API-P5, API-P7)
- **API-108** A Temporal that cannot be reached at the start is reported once, within 7 seconds, by one record under a fixed text of its own, with nothing of the error.
  Without it, a wrong address would go unnoticed. (for API-P9, API-P10)
- **API-109** A stop and a failed start close the connection to Temporal only after every call on it has ended, each within its deadline, and then end as they otherwise would.
  Without it, a call still being tried ends the process as damaged. (for API-P9, API-P12)
- **API-110** Once a Temporal that refused connections accepts them again, the API's starts reach it within 10 seconds.
  Where a try to connect hangs instead, as when packets are dropped, no time is promised, and recovery starts the work (API-33).
  Without it, choices made after an outage would still wait for recovery. (for API-P5)

## Concerns

| Concern                   | Answer                                                                                                             |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Authorization             | API-16 to API-18, API-20, API-21, API-25, API-26, API-99, API-100; the owning operation decides                    |
| Untrusted input           | API-10 to API-14, API-20, API-23, API-30, API-47, API-51, API-70, API-90, API-98                                   |
| Secrets and personal data | API-6, API-22, API-34, API-35, API-42, API-50, API-62, API-95                                                      |
| Concurrent calls          | API-29; two commands that meet are settled by the package that owns them                                           |
| Repetition and retry      | API-31, API-32, API-46, API-71, API-104                                                                            |
| A dependency fails        | API-4, API-18, API-29, API-33, API-39, API-55, API-71, API-87, API-94, API-96, API-97, API-102, API-107 to API-110 |
| Atomicity                 | None: it opens no transaction; `202` and `200` say what their owner has committed (API-32, API-71).                |
| Retention and erasure     | API-29: only counts, for one minute. What a person owns is kept and erased by its package.                         |
| Telemetry                 | API-47 to API-53, API-62, API-63, API-69, API-91, API-95, API-105, API-108                                         |
| Paid or external calls    | API-1, API-31 to API-33, API-92: the API calls no provider itself, and starts stored work under its one identity.  |

## Not required

- Business rules, SQL, workflows, provider calls and their timeouts: the owning packages.
- Making and checking a session, and the checks of the authentication routes: [AuthN](../../packages/platform/authn/REQUIREMENTS.md). Dropping what a page holds when its session has changed: [authn-web](../../packages/web/authn/REQUIREMENTS.md).
- That a command counts once, and who may do what: the owning packages, under [data integrity](../../docs/system/data-integrity.md) and [identity and access](../../docs/system/identity-and-access.md).
- Versions in the address: the one client is our own Web application, which shares the packages' schemas; API-61 says what holds during a rollout.
- A client generated from the description, and the endpoints of Web's own server in it: Web shares the packages' schemas.
- Compression of answers, and TLS in a release: the [Gateway](../../infra/kubernetes/platform/gateway/REQUIREMENTS.md).
- Shedding load when the process is busy, and a startup probe: not until a measured load needs them ([capacity is claimed only from measurement](../../docs/system/performance-and-capacity.md#admission-and-bounds)); the listener opens only when everything else is open.
- What the Collector lets through and the exact words of what is exported: the [observability installations](../../infra/platform/observability/dev/REQUIREMENTS.md).

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** the readers of Stripe's and of object storage's settings stop at the first malformed one, so a start that fails names the second only at the next try. Decides: the tech lead, how. Waits: API-117.
- **Defect:** an encoded body is unpacked at three addresses, a sign-in, a sign-out and Stripe's webhook, where the other routes refuse it. Decides: the tech lead, how. Waits: API-12, API-77, API-98.
- **Defect:** refused access leaves no line in the log, that of the operators' pages included. Requests are counted by their status, so a rise can be seen, but not what was tried. Target: a line with the time, the kind of event, the route and a code from a fixed list, without a token, cookie, address or name, and limited in number. Whether it may hold the id of an account or a trace of the network address is for the owner. Decides: the tech lead, how ([#321](https://github.com/DenisSkulovic/offscreen-rpg/issues/321)).
- **Defect:** requests that cost much more than others, such as those that ask Stripe or read a picture, have no lower limit of their own. Target: one small limit for each account on what asks Stripe, and a limit on how many pictures are read at once. Decides: the tech lead, how. Waits: API-P6, API-28 ([#340](https://github.com/DenisSkulovic/offscreen-rpg/issues/340)).
- **Defect:** a crash leaves only `api fatal error`, and an answer `500` leaves only its code, status and request number. Neither record names the class or the code of the error and of its causes, or where in our code it arose, so a new defect of a release cannot be found from the log. Decides: the tech lead, how. Waits: API-43, API-60 ([#351](https://github.com/DenisSkulovic/offscreen-rpg/issues/351)).
- **Defect:** only one controller sends an answer through its route's schema. Elsewhere the compiler alone checks it and lets an additional field pass, so a field that was not agreed could be sent. No leak was found. Decides: the tech lead, how. Waits: API-34 ([#353](https://github.com/DenisSkulovic/offscreen-rpg/issues/353)).
- **Defect:** lists differ in form: the next page is `next` in some and `nextCursor` in others, the entries are `items` or `accounts`, and two lists have no pages. Whoever builds a page handles each in its own way. Decides: the tech lead, how. Waits: API-90 ([#353](https://github.com/DenisSkulovic/offscreen-rpg/issues/353)).
- **Defect:** an idle connection is closed after 65 seconds, which is meant to be longer than the Gateway keeps it. Traefik's default is 90 and nothing sets it, so the Gateway may send a request on a connection that the API is closing. Decides: the tech lead, how. Waits: API-64 ([#353](https://github.com/DenisSkulovic/offscreen-rpg/issues/353)).
- **Defect:** the composition is tangled: the sign-in check is handed into every module by hand, the database is provided in three places, four forms of a refusal are translated by four helpers, the list of routes for the figures is kept by hand, and `AuthOperations` in `modules/auth` also holds the work on Stripe's events that a stop waits for. A change has to be made in several places, and a new route can be missing from the figures. Decides: the tech lead, how ([#353](https://github.com/DenisSkulovic/offscreen-rpg/issues/353)).
- **Defect:** the delay before a stop, the drain and the flush of telemetry together take the whole 30 second grace period, so when all three run to their limit the process can be killed before telemetry is sent. Decides: the tech lead, how. Waits: API-65 ([#164](https://github.com/DenisSkulovic/offscreen-rpg/issues/164)).

### Questions for the owner

None was found: nothing open here is for the owner to decide.

### For the tech lead to find out

- **Needs clarification:** is a notice that cannot be sent to be recorded each time? While Redis is gone, `story notice not sent` is written for every publish, beside the one record of the outage (API-105). Recommended: count it, or drop it while the outage is reported. Decides: the tech lead. Waits: API-105.
- **Needs clarification:** should an operator find the API's records of hints and previews that fail? It writes `story notice not sent`, `story notices unavailable` and `story previews unavailable`, and the development Collector drops all three, because none is among its declared messages. Recommended: declare the last two, and settle the first with the question above. Decides: the tech lead. Waits: API-74, API-94.
- **Needs clarification:** are notices and previews to come back by themselves after a first subscription that failed? The API closes the connection and writes one record, and they stay off until a restart. Recommended: try again. Decides: the tech lead. Waits: API-74, API-94.
- **Needs clarification:** is a request that is refused with `401` to be counted? Today no limit applies to it, and the Gateway [has none either](../../infra/kubernetes/platform/gateway/REQUIREMENTS.md#not-required). An invented cookie costs little: AuthN refuses its signature without asking the database. A cookie that we once gave out and that has ended costs one read of the database for each request. Recommended: count a request without a valid session per client address, as on a public route. Decides: the tech lead. Waits: API-P6, API-28.
- **Needs clarification:** who needs the client address that AuthN is given? No limit uses it: this application counts by the address itself (API-30), and AuthN's own limits are off. It is stored with the session, and [nobody was found who reads it there](../../packages/platform/authn/REQUIREMENTS.md#for-the-tech-lead-to-find-out) (AN-91). Recommended: settle both together. Decides: the tech lead. Waits: API-84.
- **Needs clarification:** what goes wrong when an answer names the software that made it? The source is public. Recommended: go on leaving it out, which the library for safe headers does by itself, and drop the statement. Decides: the tech lead. Waits: API-93.
- **Needs clarification:** does anybody need the exports of this application? No other unit imports them; only the test of their names does. Recommended: remove the two entries. Decides: the tech lead. Waits: API-72.
- **Needs clarification:** is the refusal of a `HEAD` request to forbid caches too? It is the one answer under `/api` without `no-store`; it has no body and holds nothing private. Recommended: yes, for one rule without an exception. Decides: the tech lead. Waits: API-35.
- **Needs clarification:** what goes wrong when another website shows one of our answers in a frame? An answer has no button to press; the one page here exists only in local development. Recommended: keep the header, which the same library sends by itself, and drop the statement. Decides: the tech lead. Waits: API-101.
- **Needs clarification:** is the counting of limits to be tried against a real Redis? `SharedRateLimitStorage` never runs against one in a test of this application; only the test of the Redis chart runs its commands. Decides: the tech lead ([#164](https://github.com/DenisSkulovic/offscreen-rpg/issues/164)).
