# WEB-REQ-01 | The Web app has a target requirement set

**Type:** Documentation
**State:** Done, 2026-12-11. Owner approved the set and decisions D1 and D2; squash-merged to `main`. Conformance is a separate issue per unit.
**Parent:** [Component requirements](../../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation): a great Next.js app by the best industry standards, a skeleton that composes the monorepo's packages, aiming above the current code, with great visibility, observability, logging, stability and performance.

## Outcome

[`apps/web/REQUIREMENTS.md`](../../../../../apps/web/REQUIREMENTS.md) (ID prefix `WEB`, WEB-1 to WEB-56) states what a sound Next.js App Router host must guarantee. Every existing unit test is titled with the IDs it proves or listed below. Every unbuilt statement has an expected failure (`it.fails`) or, where only the built server can show it, an `it.todo`. The set passes the [self-audit](../../../../../.agents/skills/component-requirements/SKILL.md#self-audit).

## Requirements

- **Kind of change:** requirements change (specification only). Production code does not change here; conformance is the next issue.
- **Sources:** the [`apps/web` law](../../../../../.agents/rules/architecture-boundaries.md#appsweb--a-conventional-nextjs-foundation), the [web stack conventions](../../../../../.agents/rules/stack-web.md), [identity and access](../../../../../docs/system/identity-and-access.md), [security boundaries](../../../../../docs/system/security-boundaries.md), [privacy and data lifecycle](../../../../../docs/system/privacy-and-data-lifecycle.md), [observability and operability](../../../../../docs/system/observability-and-operability.md), [compatibility and delivery](../../../../../docs/system/compatibility-and-delivery.md), the [accessibility](../../../../../docs/product/policies/accessibility.md) policy, the [vision](../../../../../docs/product/foundations/vision.md), the [observability package](../../../../../packages/foundation/observability/REQUIREMENTS.md), and the consumers: authn-web (the sign-in failure value), the release chart (probes, signals) and the development launcher.
- **Industry basis:** the Next.js App Router documentation (file conventions, `error.tsx` and `global-error.tsx` with the error digest, `instrumentation.ts` and `onRequestError`, the OpenTelemetry guide, the Content Security Policy guide with a per-request nonce, standalone output and its `SIGTERM` handling, environment variables and `NEXT_PUBLIC_` inlining); the OWASP Secure Headers project and CSP cheat sheet; WCAG 2.2 (3.1.1 language, 2.4.2 page titled, 1.4.4 resize text); the OpenTelemetry HTTP server semantic conventions and W3C Trace Context; Kubernetes pod termination and probe semantics; the Twelve-Factor config and disposability factors.

## Decided by convention

The owner accepts mainstream choices without being asked. These entered the set on that basis:

| Statement                                          | Convention                                                                                                               | Replaces                                                                     |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| WEB-7 configuration refuses startup                | Twelve-Factor fail-fast, validated environment at boot                                                                   | Starting anyway and answering `503` on readiness and on every private page   |
| WEB-25 nonce-based CSP                             | Next.js CSP guide, OWASP                                                                                                 | A CSP with only `frame-ancestors`, `base-uri`, `object-src`                  |
| WEB-26 `Permissions-Policy`                        | OWASP Secure Headers                                                                                                     | None                                                                         |
| WEB-28, WEB-29 error reference and root error page | Next.js `error.tsx` digest, `global-error.tsx`                                                                           | A generic page with no quotable reference; nothing for a failing root layout |
| WEB-32 page titles naming Storyhand                | WCAG 2.4.2; Next metadata title template                                                                                 | "Offscreen RPG" on every page                                                |
| WEB-35, WEB-37, WEB-49 readiness, drain, deadline  | Kubernetes termination: not ready first, drain, finish under the grace period                                            | Next closes the listener at once, no deadline                                |
| WEB-36 probes not public                           | Internal endpoints never public ([trust boundaries](../../../../../docs/system/security-boundaries.md#trust-boundaries)) | The `/` HTTPRoute rule also routes `/healthz`                                |
| WEB-38 crash-only                                  | Node default for unhandled rejections; orchestrator restarts                                                             | Unverified                                                                   |
| WEB-40 to WEB-43 request diagnostics               | OpenTelemetry HTTP server conventions, Next's built-in spans, `onRequestError`                                           | Runtime metrics only; the Collector drops every Web log                      |

## Owner decisions

Both decided by the owner on 2026-12-11 ("as long as it is best industry standard, absolutely"), as recommended:

| #   | Decision                                                                                                                                                                  | Where it is written                                                                                                                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **Browser diagnostics.** Browsers report Core Web Vitals and unhandled errors to one narrow Web endpoint: schema-exact, size-capped, rate-limited, sampled, content-free. | WEB-2, WEB-51 to WEB-54, the WEB-56 objectives (Google's "good" thresholds at p75); the Collector admits them and the Overview dashboard shows them (OBG-30, OBG-31).                                                                   |
| D2  | **One trace from page to database.** The API joins incoming W3C trace context; the release route and Web's development forwarding strip it from browser requests.         | WEB-41, WEB-55; [API request telemetry](../../../../../apps/api/REQUIREMENTS.md#request-telemetry); [workloads](../../../../../infra/workloads/README.md#required-behavior). This settles API-REQ-01's D8, which that issue must adopt. |

**Display settings storage** (for WEB-50): no unit stored them. They are account data, so they are written into [Authn](../../../../../packages/platform/authn/REQUIREMENTS.md) (AN-22 widened, AN-54 to AN-57), the unit that owns the user record and the current-user read, with an API statement for changing them. That is the mainstream place for user preferences; moving them to a separate account package later is a design choice that would not change the statements' meaning.

## Requirements written into other units

| Unit                                                                                         | Statements (all not built)                                                                                        |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| [Authn](../../../../../packages/platform/authn/REQUIREMENTS.md)                              | AN-22 (projection carries display settings), AN-54 to AN-57; todo tests in `test/session.test.ts`                 |
| [API](../../../../../apps/api/REQUIREMENTS.md)                                               | Request telemetry joins incoming trace context; the session user changes only their own display settings          |
| [Development observability](../../../../../infra/platform/observability/dev/REQUIREMENTS.md) | OBG-30 (admit Web's signals), OBG-31 (Web on the Overview dashboard); todo tests in the group's integration suite |
| [Workloads](../../../../../infra/workloads/README.md#required-behavior)                      | No `/healthz` routing, trace headers stripped at the route, pre-stop delay before `SIGTERM`                       |

Not written: the settings screen in [authn-web](../../../../../packages/web/authn/REQUIREMENTS.md), whose set is still a stub; the [settings page](../../../../../docs/product/experience/settings.md) already owns that behavior.

## Handoff

**Not built** (expected failure `it.fails`, or `it.todo` when only the built server shows it): WEB-7, WEB-25, WEB-26, WEB-28, WEB-29, WEB-32, WEB-35, WEB-36, WEB-37, WEB-38, WEB-40, WEB-41, WEB-42, WEB-43, WEB-49 to WEB-56. WEB-3, WEB-46, WEB-47 and the shutdown half of WEB-35 are built or trivially true but are only observable on the built server, so they are `it.todo` as well.

**Conformance (next issue) needs, beyond `apps/web`:**

- A built-server specification suite: the standalone server against a stub API, replacing the `it.todo` cases in `src/app/built-server.test.ts`.
- The development Collector admission ([OBG-3](../../../../../infra/platform/observability/dev/REQUIREMENTS.md)) widened for Web's request metric, failure log records and spans; it drops every `game-web` log record today.
- The release chart: a `preStop` delay for WEB-37 and an HTTPRoute that does not route `/healthz` (WEB-36).
- The `(not built)` statements written into Authn, the API, development observability and the workloads chart (above).

**Statements traced only to a consumer:** WEB-15 (authn-web's `errorCallbackURL` of `/sign-in?error=signin`).

**Untraced tests:**

- `public-pages.test.tsx` "renders the homepage with sign-in link": the placeholder `/` page. No requirement owns its copy, which still says "role-playing adventures", against the vision. Kept until the first-contact screen replaces the page; not given an ID.
- `api-internal-url.test.ts` "keeps the transpile and standalone settings": an implementation test (the image needs standalone output; the transpile list follows the [stack rule](../../../../../.agents/rules/stack-web.md#web-package-shape)). No ID.
- `e2e/`: the Playwright suite of the whole local stack. Its cases are product and system journeys, not Web specification tests; they were not retitled. Several are marked NOT RUN in their headers.

**Moved content:** the README's old Requirements section became WEB-9, WEB-22 and WEB-23. The README now holds the route map (route, screen, package, product page), the source map, commands and known gaps.

**Removed behavior:** none. WEB-7 and WEB-35 will make the current readiness check of the API origin unnecessary; conformance removes it.

## Verification

- Web unit suite (`vitest run`): 11 files PASS, 1 skipped; 112 tests PASS, 19 todo. Expected failures: WEB-26, WEB-28, WEB-29, WEB-32, WEB-35.
- Authn unit suite: 15 tests, 11 PASS, 4 todo (the AN-54 case fails as expected).
- Development observability integration suite: syntax checked only; the suite needs Docker and the group. NOT RUN.
- Web typecheck PASS; ESLint on every changed source and test file PASS; `pnpm check:structure` PASS.
- Built-server cases, e2e journeys: NOT RUN.
