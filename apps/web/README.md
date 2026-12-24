# Offscreen Web

The Next.js host of Storyhand's participant and operator interfaces.

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

## Boundary laws (binding)

A conventional Next.js App Router foundation, nothing more. It owns routes, layouts, rendering/caching policy, metadata, the server session read, health endpoints and configuration. A page only **mounts** a screen; screens, feature state, hooks, forms and API clients live in workspace packages (`@offscreen/authn-web` under `packages/web/authn`). Never here: business rules, SQL/Drizzle, provider or AI calls, billing logic, workflow code, a component library, a custom server, homemade auth/data-fetching/caching, or `lib/`/`utils/` dumping grounds. Binding laws: [architecture boundaries](../../.agents/rules/architecture-boundaries.md).

## Layout

Routes, the screen each one mounts and the product page it realizes:

| Route                                                  | Screen (package)                                                 | Product page                                                                                           |
| ------------------------------------------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `/`                                                    | a placeholder until the public demonstration exists (WEB-59)     | [first contact](../../docs/product/experience/first-contact.md)                                        |
| `/sign-in`                                             | `SignInScreen` (authn-web)                                       | [first contact](../../docs/product/experience/first-contact.md)                                        |
| `/account`                                             | `AccountScreen` (authn-web)                                      | [settings](../../docs/product/experience/settings.md)                                                  |
| `/account/billing` | `BillingScreen` (billing-web) | [membership](../../docs/product/experience/membership.md) |
| `/home`, `/stories`                                    | `HomeScreen`, `MyStoriesScreen` (stories-web)                    | [stories home](../../docs/product/experience/stories-home.md)                                          |
| `/stories/new`, `/stories/starts/[clientKey]`         | `NewStoryScreen`, `LaunchStatusScreen` (stories-web)             | [story creation](../../docs/product/experience/story-creation.md)                                      |
| `/stories/[storyId]`                                   | `NowScreen` (story-play-web)                                     | [reading and choosing](../../docs/product/experience/reading-and-choosing.md)                          |
| `/stories/[storyId]/history`, `.../history/[sequence]` | `JournalScreen`, `PublicationScreen` (story-play-web)            | [journal and return](../../docs/product/experience/journal-and-return.md)                              |
| `/stories/[storyId]/archive`                           | `ArchiveScreen` (library-web)                                    | [library and workbench](../../docs/product/storyteller/library-and-workbench.md#what-participants-see) |
| `/control`, `/control/[userId]`                        | `AccountListScreen`, `AccountDetailScreen` (admin-web)           | [accounts and spending](../../docs/product/experience/operator-accounts-and-spending.md)               |
| `/dev/stories/[storyId]`                               | `WorkbenchScreen` (story-workbench-web), development server only | [library and workbench](../../docs/product/storyteller/library-and-workbench.md)                       |
| `/healthz/live`, `/healthz/ready`                      | the probes (`app/healthz/`)                                      |                                                                                                        |

- `app/(authenticated)/` and `app/(control)/`: the private pages. Each calls `requireUser()` itself and wraps its screen in `PageIdentity`; there is no layout- or proxy-level gate.
- `src/`: the host's own code, file by file in the [file list](REQUIREMENTS.md#files).
- `app/globals.css`, `postcss.config.mjs`: the single Tailwind entry. It imports `@offscreen/design-system/theme.css` and registers each activated app directory and workspace package with an explicit `@source`. `next.config.ts` `transpilePackages` and the `apps/web` dependencies name those same packages: JIT workspace source, no build step, no second compiler.
- `next.config.ts`: the security headers on every non-`/api` path, and under `next dev` only the `/api/:path*` rewrite to the loopback HTTPS API.
- `instrumentation.ts`, `instrumentation-node.ts`: process startup (the Node-only part in its own module): refuses invalid configuration, exits on an unhandled failure, bounds shutdown, enrolls in telemetry as `game-web`, with Next's spans reduced to an attribute allowlist and the proxy's span left out.
- `instrumentation-client.ts`: reports unhandled errors of the browser, from before the page is interactive.
- `app/browser-reports/route.ts`: the report endpoint, which records one observation or one `browser error` record for each accepted report.
- `proxy.ts`: the per-request nonce Content Security Policy on pages.
- `*.spec.ts(x)`: the unit tests, each beside the file it tests, in `src/`, `app/` and the root; `test/public/` holds the cases about the host as a whole.
- `test/server/`: the built-server specification suite (Playwright, stub API, the e2e host alias and egress guard), with the limit of each route's first JavaScript.
- `e2e/`: the end-to-end cases of the whole local stack (product and system behavior, not this set's specification tests), written to the [end-to-end testing standard](../../.agents/rules/end-to-end-testing.md): `fixtures/` arranges people, stories and the operator and goes to a place, `screens/` names the parts of each screen, `support/` runs the stack. [What they prove](e2e/README.md).

## Commands

```bash
pnpm --filter @offscreen/web dev        # via scripts/dev.sh web: role from .env.web, waits for the API over TLS
pnpm --filter @offscreen/web build
pnpm --filter @offscreen/web typecheck
pnpm test:unit --filter=@offscreen/web
pnpm test:integration --filter=@offscreen/web   # the egress guard, then the standalone server against a stub API (test/server)
```

Developer inspection panels are off unless the root `.env.web` has `OFFSCREEN_DEV_WORKBENCH=1`, which only `next dev` reads; the API must also list you ([local opt-in](../../docs/guides/story-play.md#inspection-panels-optional)).

**Known tooling limitation:** the two story pages use the intentional `@story-host` alias, which dependency-cruiser may report as unresolved. The checker should resolve the ordinary TypeScript alias and inspect the development adapter through its normal source scan, without globally suppressing unresolved imports. This does not change the phase-specific Next.js release boundary.

Host development refuses app-local `.env*` files in `apps/web`, which Next would load; configuration is the root `.env.web`. A deployment supplies `API_INTERNAL_URL=http://game-api:3001`.

## Known gaps

Against the [requirement set](REQUIREMENTS.md), the statements marked `(not built)` and, beyond them:

- **Release routing.** The release chart still routes `/healthz` publicly and has no pre-stop delay ([workloads WL-14, WL-16](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior)).
- **A page that fails after its header was sent leaves no record while telemetry export is off** (WEB-42, WEB-43): the failure is joined to its request by the trace identifier, which is not made then, and the status is 200. With export on, the record is written.
- **Knip leads:** `zod` is declared but unused; `page.dev.tsx` and `@offscreen/story-workbench-web` are reported unused because Knip does not read the development page extension.
