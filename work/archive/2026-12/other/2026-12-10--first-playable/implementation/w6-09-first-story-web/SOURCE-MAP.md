# W6-09 | Source map

Verified 2026-12-06 on `main` `9ec1a05f4`, which is identical to the Wave V target for `apps/web` and `packages/web`.

| Anchor                                                    | Verified fact                                                                                                                             | Planned delta                                      |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `apps/web/app/(authenticated)/`                           | Contains only `account/page.tsx`; there is no layout                                                                                      | Adds `layout.tsx` and the story routes (T01, T07)  |
| `apps/web/src/server/session.ts:26–60`                    | `fetchSessionUser` (cookie, `no-store`, `SessionBackendError` on parse failure); `requireUser` uses `cache()` and redirects to `/sign-in` | Returns `ownerTag` through the parsed schema (T01) |
| `packages/web/authn/src/components/sign-in-button.tsx:69` | `callbackURL: '/account'`                                                                                                                 | `/home` plus the allowlisted `returnTo` (T01)      |
| `packages/web/authn/package.json`                         | JIT `exports {".": "./src/index.ts"}`; Testing Library catalog devDependencies                                                            | Shape template for the two new packages            |
| `apps/web/next.config.ts:29`                              | `transpilePackages: ['@offscreen/authn-web', '@offscreen/design-system']`                                                                 | Adds `stories-web` and `story-play-web` (T07)      |
| `apps/web/vitest.config.ts`                               | happy-dom; MSW via node fetch; `server-only` stubbed                                                                                      | Same for the packages                              |
| `pnpm-workspace.yaml:9,14–17,38`                          | `packages/web/*` already in the workspace; Testing Library pinned; `msw` allowed                                                          | Catalog adds `@tanstack/react-query` (custodian)   |
| Playwright                                                | No `playwright.config*` anywhere in the repository                                                                                        | Browser proof is held (gap G2)                     |

## Gaps

Flagged for readiness review.

- **G1 Shared `OwnerScope` — resolved.** `OwnerScope` stays in `@offscreen/authn-web`, mounted only by the app's authenticated layout with `key={ownerTag}`; it handles 401 and 409 centrally in the Query caches. Capability packages take `ownerTag` as a prop, set the header in their own `queries.ts` and use `useQueryClient()`. No peer import.
- **G2 Browser harness — resolved for W6-11.** Playwright is the stack default ([stack web](../../../../../../../.agents/rules/stack-web.md)). W6-11 installs `@playwright/test` at `apps/web/playwright.config.ts` with `apps/web/e2e/`, a `webServer` running API and web against disposable PostgreSQL, Redis and Temporal, Chromium, user-facing locators and no provider. This Change keeps component-level proof.
- **G3 Developer capability flag — resolved.** `GET /api/dev/capabilities` (W6-10) returns `{inspect, hold}` in the development POC and 404 elsewhere; `/me` is unchanged.
