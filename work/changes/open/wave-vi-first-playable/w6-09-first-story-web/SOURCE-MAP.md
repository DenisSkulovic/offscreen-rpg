# W6-09 | Source map

Verified 2026-12-06 on `main` `9ec1a05f4`, which is identical to the Wave V target for `apps/web` and `packages/web`.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `apps/web/app/(authenticated)/` | Contains only `account/page.tsx`; there is no layout | Adds `layout.tsx` and the story routes (T01, T07) |
| `apps/web/src/server/session.ts:26–60` | `fetchSessionUser` (cookie, `no-store`, `SessionBackendError` on parse failure); `requireUser` uses `cache()` and redirects to `/sign-in` | Returns `ownerTag` through the parsed schema (T01) |
| `packages/web/authn/src/components/sign-in-button.tsx:69` | `callbackURL: '/account'` | `/home` plus the allowlisted `returnTo` (T01) |
| `packages/web/authn/package.json` | JIT `exports {".": "./src/index.ts"}`; Testing Library catalog devDependencies | Shape template for the two new packages |
| `apps/web/next.config.ts:29` | `transpilePackages: ['@offscreen/authn-web', '@offscreen/design-system']` | Adds `stories-web` and `story-play-web` (T07) |
| `apps/web/vitest.config.ts` | happy-dom; MSW via node fetch; `server-only` stubbed | Same for the packages |
| `pnpm-workspace.yaml:9,14–17,38` | `packages/web/*` already in the workspace; Testing Library pinned; `msw` allowed | Catalog adds `@tanstack/react-query` (custodian) |
| Playwright | No `playwright.config*` anywhere in the repository | Browser proof is held (gap G2) |

## Gaps

Flagged for readiness review.

- **G1 Shared `OwnerScope`.** FSX §6 requires one tag-scoped `QueryClient` for every private page, and both capability packages need it. T01 places it in `@offscreen/authn-web` (session-scoped). The readiness reviewer confirms that a capability `-web` package importing `authn-web` is a permitted lower-level dependency, not a forbidden peer import.
- **G2 No browser harness.** FSX §10 and LWP §13 require real-browser runs (two tabs, 320 px, keyboard, SSE). Stack web defers Playwright until a deployed-like stack exists. The component suite covers logic only. The browser runs stay with W6-11 and need a harness decision (Playwright is the stack default).
- **G3 Developer capability flag.** FSX shows **Hold after initialization** and **Inspect** when "the server reports the capability". No DTO field is named for it. W6-10 adds `devCapabilities` to `/me` or to a dedicated read. This Change renders the controls only when the field is present.
