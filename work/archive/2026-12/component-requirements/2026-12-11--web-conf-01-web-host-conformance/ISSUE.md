# WEB-CONF-01 | The Web host meets its requirement set, apart from telemetry

**Type:** Change
**State:** Done, 2026-12-11.
**Parent:** [Component requirements](../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation): "go for what is best and most conventional".

## Outcome

The Web host meets WEB-7, WEB-25, WEB-26, WEB-28, WEB-29, WEB-32, WEB-35, WEB-38 and WEB-49 of [its set](../../../../apps/web/REQUIREMENTS.md), and the statements only a running server shows (WEB-3, WEB-24 to WEB-27, WEB-35, WEB-37, WEB-38, WEB-46, WEB-49) are proven by a suite that runs the built standalone server against a stub API.

## Requirements

- **Kind of change:** maintenance against the baseline, with one small requirements change made first: WEB-7, WEB-35, WEB-37 and WEB-38 are restated for the conventional mechanism (WEB-7: Next listens before `register` runs, so the refusal comes before any request is served, not before a connection). After review, WEB-25 states the inline-style allowance, WEB-28 is narrowed to server-rendering failures until browser reports exist, and WEB-38 applies to the production server only. The release chart takes a pod out of routing before `SIGTERM`, and Next's own handler drains, so Web needs no not-ready interval of its own. WEB-38 keeps the error's class in its record.
- **Out of scope:** the telemetry statements (WEB-40 to WEB-43, WEB-47, WEB-51 to WEB-55). Next's own spans carry full URLs, so they need a sanitizing export in the observability package and the Collector admission (OBG-30) together; that is WEB-CONF-02. WEB-50 waits on Authn (AN-54). WEB-36 is the release chart's.

## Plan

1. Restate WEB-35, WEB-37, WEB-38; write the built-server suite (`test/server/`, `pnpm --filter @offscreen/web test:server`); see it fail.
2. `proxy.ts`: a per-request nonce Content Security Policy on pages, following the Next.js guide; the root layout renders dynamically so every page carries the nonce.
3. `next.config.ts`: `Permissions-Policy`.
4. `instrumentation.ts`: refuse to start on invalid configuration; crash-only handlers ahead of Next's; the shutdown deadline.
5. Error reference on `error.tsx`, a `global-error.tsx`, page titles naming Storyhand.
6. Readiness answers from the process alone.

## Handoff

- **Built:** WEB-7, WEB-25, WEB-26, WEB-28 (server-rendering failures), WEB-29, WEB-32, WEB-35, WEB-38 (production server), WEB-49. Built-server suite `test/server/` (11 cases) proves WEB-3, WEB-7, WEB-24 to WEB-27, WEB-35, WEB-37, WEB-38, WEB-46, WEB-49.
- **Verification:** `pnpm --filter @offscreen/web test:server` 11 PASS; Web vitest 115 PASS, 11 todo; typecheck, eslint, `check:structure` PASS. `next dev` loaded `/sign-in`, `/` and a 404 in Chromium with no CSP violation. The e2e journeys (`apps/web/e2e`) were NOT RUN; signed-in and workbench pages were not checked in a browser for CSP violations.
- **Review:** one independent code review, ACCEPT WITH FIXES; the three Medium and four of the five Low findings were fixed in 9c3a02037. Kept: the WEB-49 case holds a request whose headers never finish rather than an admitted one.
- **Owner trade-off (WEB-38):** crash-only means a stray unhandled rejection restarts the replica and drops its other in-flight requests, where Next would log and continue. That is the industry convention for a supervised process and what the set requires.
- **Removed:** the readiness route's API-origin check (readiness now answers from the process; invalid settings stop startup instead).
- **Next:** WEB-CONF-02 (telemetry with the observability sanitizing export and OBG-30/31); the release chart issue (WEB-36, pre-stop delay, trace-header stripping); WEB-50 after AN-54; the e2e journeys on this build.
