# UI-D01 | E1 frontend engineering foundation

**Standing:** E1 proposed candidate for independent design review, 2026-12-04; G01 design evidence resolved, not independently defended, owner-ratified, Ready or commissioned. Freeze the published candidate SHA before review. Repository `DenisSkulovic/offscreen-rpg`, integration `main`, source observation `ce7650b27cbaaa959678e13d92ee92c36936f716` (one descendant of selection `fc0786b159b7e45f8b3ebc26267586e34cfd2a6a`, no Web/monorepo path change in that comparison). Impact refresh at `c65aca2d6cf5fb8e7a5d1efd5a2b9bf90fe3e466`: eight descendant commits, no changes to Web/authn source or manifests, workspace or Turbo config; MONO A2 landed with direct static import/reexport enforcement for authn-web and obsolete prefix rule removal. Current Web lock importers and targeted package-pin scan unchanged. Source baseline retained for historical observations; updated integration standing below governs the proposal. Local checkout, installed modules and uncommitted changes unobserved. No source, canonical policy, manifest, lockfile, CI, resource or production changes authorized. [Dossier](PROPOSAL.md) owns scope; [archived WEB-D01](https://github.com/DenisSkulovic/offscreen-rpg/blob/3d1c7b381e3695fa0bbcf0a10d042e2837d43f33/work/designs/archive/web-app-foundation/README.md) remains accepted source baseline, with its native browser/OAuth/artifact closure obligations intact. G01 evidence refresh at published main `9d75260ed6309f198ef9f029f2bad38b7882bafc` (one descendant of the prior refresh; only the UI draft and its minutes added). Owner receipt reports local HEAD `483393ba0437c1d1fc45ebdef25b049b97e1bd3c`, not remotely accessible at inspection; no claims about that checkout's other changes. The registry evidence is independent of its unpublished source. Impact refresh at published main `d7ef905ed379bdead26a89efcbcd7a67b3639086`: MONO B1 source accepted and archived at `483393ba0437c1d1fc45ebdef25b049b97e1bd3c`; resolving `catalog:` against the new default catalog produces identical complete effective Web and authn-web manifests, and the two lockfile importer version/link sequences (including peer contexts) are unchanged. The owner receipt local HEAD is now published as this B1 commit. The archived MONO proof reports full frozen install, 16/16 build, API/Web pruned frozen install/build and API production reinstall PASS; these are predecessor receipts, not UI-D01 reruns. B2 remains to be refreshed at dispatch. Use existing catalog entries for matching reused dev/runtime pins; preserve explicit peer pins and exact new library pins. No change to dependency selection or Web source. G02–G05 remain downstream; G06 held. Later query/form consumers are conventions and change scenarios, not activated work.

## 1. Outcome and source gap audit

Two ordinary real screens (sign-in, account) become the first users of one modest source-consumed design system, with a coherent neutral theme, accessible controls and responsive composition. The existing behavior, routes, authentication SDK, server session semantics, health endpoints, security headers, API routing and standalone output remain intact. Home/error/not-found receive the minimum compatible styling needed when global CSS changes. No fake product, gameplay design, new authentication flow, client identity cache or API endpoint. Product visual identity remains an owner decision.

| Actual anchor at inspected revision                                                                       | Observation                                                                                                                                                                                                                                  | E1 delta / preserved invariant                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web/app/layout.tsx` RootLayout                                                                      | Server component, `lang=en`, imports globals; no client provider                                                                                                                                                                             | Keep server root, metadata and language. Style body using CSS only. No global query provider or theme JS.                                                                                                                                     |
| `apps/web/app/globals.css`                                                                                | Universal main max-width 40rem, raw palette, global button/nav/alert/placeholder rules                                                                                                                                                       | Replace with Tailwind entry, imported tokens, explicit source paths, narrow base rules; remove obsolete blanket selectors. Each screen owns width/layout.                                                                                     |
| `apps/web/app/sign-in/page.tsx` SignInPage                                                                | Reads async searchParams; exact `error === 'signin'`; mounts package                                                                                                                                                                         | Unchanged behavior and file, preserve exact filter.                                                                                                                                                                                           |
| `apps/web/app/(authenticated)/account/page.tsx` AccountPage                                               | Calls `requireUser()` then passes user                                                                                                                                                                                                       | Unchanged file and authority. No fetch from browser to obtain same identity.                                                                                                                                                                  |
| `apps/web/src/server/session.ts` fetchSessionUser/requireUser                                             | `server-only`; request cookie forwarded to validated origin `/api/me`, no-store, redirect error, 10s timeout, schema checked; 401 alone redirects; React request-scoped cache                                                                | Preserve all branches and no-store, no cache cross request, no private render on backend failure. No change to session implementation.                                                                                                        |
| `packages/web/authn/src/sign-in-screen.tsx`, `account-screen.tsx`                                         | Server-compatible components and minimal semantic main/h1; account gets CurrentUser                                                                                                                                                          | Compose Card + ordinary responsive layout, headings, link and identity; no client directive on screens. Move screens into `screens/` only if justified; E1 retains current paths to avoid churn.                                              |
| `packages/web/authn/src/components/sign-in-button.tsx`                                                    | useRef synchronous in-flight guard, pending label/disabled, native social GitHub call with fixed destinations, failure alert, releases guard on failure                                                                                      | Change native button presentation to design-system Button; preserve all auth operations and failure behavior; add persistent live status region and keyboard proof.                                                                           |
| `packages/web/authn/src/components/sign-out-button.tsx`                                                   | same guard; only successful native response causes full navigation to sign-in; failed sign-out stays private page with alert                                                                                                                 | Same presentation-only delta. No optimistic sign-out, no automatic retry, no cookie mutation from UI. Existing contract is not expanded into new AuthN qualification.                                                                         |
| `packages/web/authn/src/auth-client.ts`                                                                   | native createAuthClient from better-auth/react with `/api/auth`                                                                                                                                                                              | Unchanged. No `useSession` or new provider; no client SDK wrapper.                                                                                                                                                                            |
| `apps/web/app/{page,error,not-found}.tsx`                                                                 | existing neutral home/error/not-found, all rely on CSS base selectors                                                                                                                                                                        | Thin host-owned neutral shell presentation only (not domain screens). Native Link and error reset unchanged. Style with semantic utilities; use Button for root error retry.                                                                  |
| `apps/web/next.config.ts`                                                                                 | transpile authn-web; standalone; dev-only single `/api/:path*` rewrite, no release rewrite                                                                                                                                                   | Append design-system, nothing else. No new Next backend.                                                                                                                                                                                      |
| `packages/web/authn/src/index.ts` + manifest                                                              | explicit two screen exports from TS source; React/Next peers; authn schemas only in screen type import                                                                                                                                       | Retain public export names, add dependency design-system. No deep private cross-package imports.                                                                                                                                              |
| `packages/platform/authn/package.json`                                                                    | separate built `./schemas` export; server/db entries distinct                                                                                                                                                                                | Browser only uses schema export; runtime server entry forbidden.                                                                                                                                                                              |
| `packages/web/authn/test/{screens,sign-in-button,sign-out-button}.test.tsx`                               | screen semantic tests, one-in-flight sign-in, fixed destinations, retryable sign-in/out failure, sign-out confirmed navigation                                                                                                               | Preserve tests, strengthen keyboard/pending/refusal/retry/throw and sign-out double-click proof; no replace-with-snapshots.                                                                                                                   |
| `apps/web/src/app/public-pages.test.tsx`, `apps/web/src/server/session.test.ts`, existing test configs    | public pages check exact callback flag; session tests present; Vitest happy-dom, server-only stub in app tests                                                                                                                               | Preserve; add actual browser/artifact proof separately. happy-dom is not CSS/browser focus proof, stub not runtime isolation proof.                                                                                                           |
| `pnpm-workspace.yaml`, `turbo.json`, `eslint.config.mjs`, `infra/images/Dockerfile.web`, `scripts/dev.sh` | Web glob already enabled; native graph/build; production direct lint now includes authn-web, obsolete prefix rule removed; design-system not yet covered; Docker prune and standalone; host script builds prerequisites then native next dev | MONO A2 source constructed; UI-D01 must extend its real production rules and proof to the new design-system scope; design-system JIT task support required. Prove CSS scanning in full + pruned source and HMR without modifying dev process. |

Observed manifest pins: Next 16.3.5, React/React DOM 19.3.0, Zod 4.6.5 (host), Better Auth 1.7.5 (authn-web), TS 5.9.3, Vitest 3.2.7, Testing Library React 16.3.2, user-event 14.6.1, happy-dom 18.0.1, Vite 7.3.8, Vite React plugin 4.7.0. Lock contains Next/React matching pins; no matching Tailwind/Base UI/TanStack React Query entries found in the targeted lock package scan. This is committed metadata, not installed or peer-compatibility proof. Root query ESLint plugin is not the runtime query library. `@offscreen/authn` root and DB import remain forbidden in browser. No new domain-owned API.

## 2. Boundaries and actual/proposed tree

```text
apps/web/                         # actual routes and host
  app/
    (authenticated)/account/page.tsx
    sign-in/page.tsx
    healthz/{live,ready}/route.ts
    layout.tsx
    page.tsx
    error.tsx
    not-found.tsx
    globals.css
  src/{app,config,server,test}/
  next.config.ts
  package.json
  tsconfig.json
  vitest.config.ts
packages/web/authn/               # actual capability
  src/
    index.ts
    sign-in-screen.tsx
    account-screen.tsx
    auth-client.ts
    components/{sign-in-button,sign-out-button}.tsx
  test/{screens,sign-in-button,sign-out-button}.test.tsx
  test/setup.ts
  package.json
  tsconfig.json
  vitest.config.ts
```

Proposed E1 (only affected paths and new workspace; no source changes now):

```text
apps/web/
  # no CLI config until an actual generator invocation is selected
  postcss.config.mjs              + Tailwind v4 PostCSS plugin
  app/globals.css                  ~ entry + explicit sources
  app/{page,error,not-found}.tsx    ~ neutral fallback presentation
  next.config.ts                   ~ transpile design-system only
  package.json                     ~ dependency + CSS build tooling
packages/web/authn/
  src/{sign-in-screen,account-screen}.tsx       ~ compose shared primitives
  src/components/{sign-in-button,sign-out-button}.tsx ~ present existing operation
  test/{screens,sign-in-button,sign-out-button}.test.tsx ~ retain/extend
  package.json                     ~ direct workspace dependency
packages/web/design-system/        + @offscreen/design-system
  README.md                        + ownership, primitive admission, usage
  package.json                     + explicit TS and CSS exports, React peers
  LICENSE.shadcn                   + upstream MIT notice for copied code
  tsconfig.json                    + standard strict Web config
  vitest.config.ts                 + standard Web test discovery
  src/
    index.ts                       + explicit named public exports
    components/button.tsx          + shadcn Base UI source
    components/card.tsx            + shadcn Card source
    styles/theme.css               + semantic tokens and base utilities
  test/
    setup.ts
    primitives.test.tsx
```

Use exact frozen Base Nova Button and Card registry bodies in [G01 receipt](prototypes/base-nova-receipt.json), copied manually as owned source. No full shadcn init, CLI dependency, components.json or generator aliases in E1: neither screen requires generator invocation or its unused starter dependencies. This is the standard source-copy mechanism, not a component runtime. For future CLI use, select an exact version and review its monorepo configuration, explicit exports and scope before running; do not broaden exports or overwrite local adaptations. No wildcard exports: `.` -> `./src/index.ts`, `./theme.css` -> `./src/styles/theme.css`. Named root exports: Button, Card, CardHeader, CardContent (the actual consumer surface); remaining registry Card subcomponents may stay in their source module, not exported across workspace boundary until used. No public `buttonVariants` function from the client module. `cn` is imported directly, no `lib/utils.ts`, direct clsx or tailwind-merge. The upstream MIT notice is preserved in the design-system workspace alongside the source. Normal repository formatting and type-only import conventions apply. See section 5 for exact source adaptations and proof.

`apps/web -> authn-web -> design-system` and `apps/web -> design-system` for the neutral retry and global CSS. Other capabilities later depend downward; capability packages never import peers or apps. Route composes capabilities. The design system has no Next dependency, API calls, session, storage, authorization logic, product states, domain schemas or custom runtime. Keep public layout primitives in HTML + Tailwind; feature-specific layout in the feature. A shared neutral shell may later be justified by real cross-feature navigation; no fictional nav items now. No `packages/web/core`, `services/api`, global store, Storybook, generic screen schema or component-specific CSS-in-JS. Standard utility classes and native generated variants are the composition mechanism.

## 3. Styling, component and accessibility decisions

Light neutral baseline, no user-facing theme toggle or dark-mode behavior in E1; use conventional semantic variables so a later theme can override values without component edits. `color-scheme: light`, system font stack, base 16px/1.5, H1 24–30px semibold, secondary 14px, 4px spacing scale (4/8/16/24/32/48), radius 8px (cards may use 12px). Use shadcn native vocabulary `background`, `foreground`, `card`, `card-foreground`, `primary`, `primary-foreground`, `secondary`, `secondary-foreground`, `muted`, `muted-foreground`, `accent`, `accent-foreground`, `border`, `input`, `ring`, `destructive`, not a second alias taxonomy. Neutral surface #FFFFFF, background #FAFAFA, foreground #171717, primary #262626 on #FFFFFF, muted #F5F5F5 with #525252, secondary/accent #F5F5F5 with #262626, decorative border #D4D4D4, input/necessary control boundary #737373, focus/link #1D4ED8, destructive #B91C1C (error text); verify all actual rendered states and contrast (including hover, focus and disabled), not only these pairs. Use explicit `--link` separate from `--ring`, both initially #1D4ED8. Default focus 2px solid visible offset 2px, preserve keyboard indicators in forced-colors. Reduced motion removes optional transition/translate; no animation required. Do not rely on translucent ring as sole focus signal. Auth actions use `h-auto min-h-11 w-full whitespace-normal py-2` and adequate wrapping; native disabled semantics, visible focus, no duplicate clicks; normal Button sizes remain available. Account outline uses `border-input` rather than the decorative default border. For outline action use sufficiently contrasting border (not decorative card border). Avoid arbitrary color classes and dynamic Tailwind class assembly. Card has no behavior; use heading element h1, not only a visual CardTitle div. Render email with overflow-wrap:anywhere; no clipping or forced desktop width. Main landmarks once per screen, no nested main. Max width 28rem sign-in, 36rem account, p-4 sm:p-6, wider screens use their own container. Navigation Link remains a link; Base UI Button's render-to-anchor role is inappropriate. Use native shadcn Card subcomponents only where they clarify markup.

Selected app CSS entry (theme contract below):

```css
/* apps/web/app/globals.css; source paths relative to this CSS file */
@import 'tailwindcss' source(none);
@import '@offscreen/design-system/theme.css';
@source "./";
@source "../src";
@source "../../../packages/web/authn/src";
@source "../../../packages/web/design-system/src";
```

Actual future capability source paths are added when that capability is used, not inferred from node_modules symlinks. `@tailwindcss/postcss` in host PostCSS config, no v3 config, no secondary CSS build. Pruned output keeps these relative paths and direct workspace edges. The CSS import and PostCSS config must be proven with exact pins, dev and release modes. The shared `theme.css` defines root values and `@theme inline` mapping `--color-background: var(--background)` etc. Body typography/colors and semantic link focus live in base layer. E1 uses native Tailwind utilities and manually copied/adapted components, not the complete starter style index. The only non-native font utility in those component bodies is replaced with `font-sans` (see section 5). Use `@custom-variant dark (&:is(.dark *));` so retained registry dark variants do not activate from OS preference while E1 is explicitly light. No `.dark` root or theme toggle now. Use a single static CSS source pipeline. No runtime fonts.

Illustrative consumer code (behavior function bodies remain exactly as inspected; code is a proposal, not implementation):

```tsx
import Link from 'next/link';
import { Card, CardContent, CardHeader } from '@offscreen/design-system';
import { SignInButton } from './components/sign-in-button';

export function SignInScreen({ failed }: Readonly<{ failed: boolean }>) {
  return (
    <main className="mx-auto w-full max-w-md px-4 py-8 sm:px-6 sm:py-12">
      <Card>
        <CardHeader>
          <h1 className="text-2xl font-semibold">Sign in</h1>
          <p className="text-muted-foreground">
            Use your GitHub account to continue.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {failed && (
            <p role="alert" className="text-destructive">
              Sign-in was not completed. You can try again.
            </p>
          )}
          <SignInButton />
          <Link className="text-link underline underline-offset-4" href="/">
            Back to home
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
```

Account uses analogous Card, h1 Account, real name and email (existing CurrentUser type), wrapping email and outline SignOutButton. No invented user attributes, account edit or new navigation. A representative interactive leaf keeps `inFlight`, `pending`, `failed`, fixed destinations and native SDK behavior. Replace button JSX only plus status announcement; preserve explicit `type="button"` and disabled. Use `aria-busy={pending}` if needed, and a mounted visually-hidden `role="status"` outside any busy region with text `Opening GitHub…`/`Signing out…` when pending; failure `role="alert"` once per failed action, clear on new attempt. The route-level callback alert and local action alert may coexist if distinct; if the same failure is repeated, avoid duplicate announcements (choose one visible error in the feature, not generic notification service). On retry maintain focus or restore to action if disabling caused focus loss; only restore when focus remains in that interaction or was lost because of disabling, never steal focus from another control. Use native disabled and actual browser proof; do not add a focus trap for plain actions. On success full navigation remains. On callback failure visible message and available retry. Unknown network outcome is not proof of provider/server state; sign-out error does not render a false logged-out success. Preserve current native AuthN correction gates, no new claim of OAuth or revocation qualification.

Start with Button and Card; don't generate Dialog, Input, Select, Toast, Skeleton, Sidebar or table until a real consumer. Future modal use native Base UI dialog focus restoration, Escape, accessible name and trigger; future form labels/field errors native first. No additional product-specific semantics in primitives. Shared Button variants can remain generated (default/outline used); do not introduce a parallel wrapper Button. Prefer normal named exports, className/children, explicit default props and composition.

## 4. State, server rendering, queries and forms

The current account is a request-time SSR read, not a mutable query. Existing sign-in/out are imperative Better Auth commands and local pending/failure state. No query installation/provider, duplicate session state, new generic API client or Server Action in E1. Keep this explicit: TanStack Query is the selected standard **when the first real screen needs client-managed server data**, not an empty framework activation. The following conventions govern that subsequent feature proposal; do not create source placeholders now.

| Kind                                                                                                 | Owner / lifecycle                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authoritative identity, resource permission, capability eligibility, saved version, operation result | API/server; browser sees minimal projection; never trust hidden/disabled UI                                                                                                                                                                                                              |
| Request-only data needed first render                                                                | Server Component with server-only HTTP loader; protected call independently checks current actor and object. API cookie forwarding restricted to fixed internal origin, `no-store`, bounded timeout, redirects refused, Zod validation. Do not pass cookie or server record into client. |
| Refetchable server data                                                                              | TanStack Query v5 feature query options; no context or local mirror; URL/query keys represent identity and parameters.                                                                                                                                                                   |
| Unsaved local draft, disclosure, pending interaction                                                 | local state/reducer; keyed by draft/entity identity; explicit reset on navigation or confirmed save.                                                                                                                                                                                     |
| Navigation, filter, page, chosen item                                                                | URL if shareable, validate input, not access authority.                                                                                                                                                                                                                                  |
| Cross-component client-only interaction                                                              | local composition/context in feature when justified; no universal store.                                                                                                                                                                                                                 |

Future query activation: client provider in authenticated route group, scoped to the current authenticated identity and any authorization context that changes data (initially server-confirmed user id, future account/tenant identity only from real contract). Keep provider as a client leaf wrapping children, not root client layout. Protected pages still call requireUser independently and supply minimal identity. `QueryClient` per server render/request (never module singleton on server); create stable client instance per mounted authenticated scope with provider above suspense boundary. Client cache in memory only, no persister or cross-tab broadcast. A full logout/navigation discards runtime cache; also cancel/remove private cache on scope change, unmount old scope, prevent old promise delivery to new client, and refresh protected page to authoritative server state. Do not reuse previousData across resource/account identity. For future same-document auth transitions key the provider on server-confirmed scope, cancel/clear old client on departure. For cross-tab session change, no promise of instantaneous invalidation; upon focus/online/private request 401, remove protected data, refresh server identity or full redirect; do not treat 403, 5xx, timeout or malformed response as logout. Avoid retries/placeholder display that keeps known-denied data visible. Test user A -> B and delayed A response, not just normal rendering. Back/forward/private-cache handling must be qualified when query activation occurs; SSR remains no-store; browser memory is not server auth. This is a candidate design, not proof of eventual permission-revocation notification.

Query key factories per feature `queries.ts`, generic -> specific, keys include every result-changing parameter (scope ID if not already isolated by provider, filters, cursor, entity id, revision when reading fixed history); never secret/cookie/token. Browser fetch same-origin `/api/...` with `credentials:'same-origin'`, no-store for private response, `redirect:'error'`, consume abort signal and bound request lifetime; validate success DTO with existing browser-safe `./schemas`; classify 401/403/404/409/422/429/5xx/network/invalid body according to actual endpoint. Do not leak raw response text, provider error or stack to UI. The route may supply server-prefetched successful data under matching key through native `HydrationBoundary`, per-request cache and same DTO; no serialize arbitrary errors or credentials; do not render independently changing values both in a server snapshot and client query. Do not hydrate unless first render genuinely benefits. Ordinary list start staleTime 30s and gcTime 5m, no retries on 4xx or malformed response, at most one retry for explicitly safe transient GET failures with bounded total time; choose per feature. Refetch on focus/reconnect for ordinary private reads; a failed background refresh with stale authorized data may show stale label + retry, but known 401/403 invalidates display. Poll operation status only while pending and only if server contract permits, stop on terminal state or unmount; no re-dispatch by mount/focus/retry. Mutation default retry false; invalidate exact affected detail/list keys after confirmed success, handle conflict with refetch and retain local draft. Optimism only for cheap reversible presentation with explicit authoritative response, snapshot/cancel/rollback and concurrent mutation fencing; not money, permission, irreversible choice, document commit or provider generation. An abort does not undo a server operation. Unknown completion remains unknown; operation-specific reconciliation is owned by backend contract.

Future screen specimen, illustrative endpoint/schema names only (not product authorization or actual imports):

```tsx
// app/(authenticated)/example/page.tsx
// Server route calls requireUser and mounts ExampleScreen from example-web.
// A real feature owns its server loader and route-specific DTO contract.
export default async function ExamplePage() {
  const user = await requireUser();
  return <ExampleScreen actorId={user.id} />;
}

// example-web/src/queries.ts (future)
export const exampleQueries = {
  list: (actorId: string, filter: string) =>
    queryOptions({
      queryKey: ['example', 'list', { actorId, filter }],
      queryFn: ({ signal }) => fetchExampleList(filter, signal),
      staleTime: 30_000,
      retry: (count, error) => count < 1 && isTransientReadError(error),
    }),
};
// fetchExampleList is a feature-owned plain fetch + DTO parse; actorId is NOT trusted as authorization.
```

A client leaf `useQuery(exampleQueries.list(actorId, filter))` renders loading (skeleton or status), blocking error (safe message, explicit retry only if retryable), empty (next action only if eligible), populated (semantic list), and background refetch (keep correctly scoped data with nonblocking indicator). No whole screen `useEffect` fetch, no duplicated query result in state. Use mutation hook only when feature needs a real command; server returns authoritative result. Error boundary for unexpected render failure, not the normal business validation path. Next `loading.tsx`/Suspense appropriate for slow route rendering; don't promise animated loading during instant SSR. A future ordinary feature developer creates its screen and components in capability package, exposes named screen, composes from route, consumes shared UI and API DTOs, adds source scanning and transpile config, tests exact authority and outcomes. No app implementation logic.

Forms: no E1 form library because OAuth buttons are actions, not editable fields. Simple real forms native `<form>` with `useActionState` if existing thin Server Action adapter is appropriate; otherwise client submit handler + same-origin API. Native submit/label/required semantics, Zod shared request schema validation before sending for feedback, API repeats authoritative validation/authorization. Associate `label`/`id`, `aria-invalid`, `aria-describedby` to field error; preserve entered values on refusal, focus first invalid field or summary only on failed submission, status/alert for result, disable duplicate submission synchronously when operation needs it; no hidden required controls or form clearing on unknown outcome. Use React Hook Form + resolver only for genuinely complex dynamic fields, exact Zod 4-compatible version then. No generic server action proxy, form schema DSL or auto-generated permission UI.

## 5. G01 dependency and source freeze

[Exact owner-supplied npm/registry receipt](prototypes/base-nova-receipt.json): 2026-12-04, Node 24.19.0, pnpm 11.19.0. All eight metadata bodies and three registry JSON bodies preserved, including integrity, engines, peer ranges, dependency lists and raw component source hashes. This is a read-only metadata/source receipt, not a generator execution or installation result. The CLI version is provenance; registry bodies are the independent source freeze and are not assumed to be bundled in that CLI tarball. The owner receipt local revision was unavailable at original inspection but is now published as the B1 commit; see the impact refresh above. Original registry receipt preserved verbatim as historical evidence.

### Exact dependency selection

| Owner           | Direct dependency (exact pin unless workspace)                                                                                                                                                                                                         | Scope / rationale                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| apps/web        | `@offscreen/design-system: workspace:*`                                                                                                                                                                                                                | runtime for neutral retry and theme export                               |
| apps/web        | `tailwindcss: 4.3.5`, `@tailwindcss/postcss: 4.3.5`, `postcss: 8.5.34`                                                                                                                                                                                 | build devDependencies; same Tailwind line, PostCSS within plugin ^8.5.25 |
| authn-web       | `@offscreen/design-system: workspace:*`                                                                                                                                                                                                                | runtime for both real screens                                            |
| design-system   | `@base-ui/react: 1.9.0`, `class-variance-authority: 0.7.1`, `cn: 0.5.2`                                                                                                                                                                                | native Button and Tailwind class composition                             |
| design-system   | React and React DOM `19.3.0` peer + dev; `@types/react` and `@types/react-dom` `19.3.0` dev                                                                                                                                                            | same React instance as host, compile and test                            |
| design-system   | `@offscreen/config: workspace:*`, TypeScript `5.9.3`, Vitest `3.2.7`, Vite `7.3.8`, `@vitejs/plugin-react: 4.7.0`, `happy-dom: 18.0.1`, Testing Library DOM `10.4.1`, React `16.3.2`, jest-dom `6.9.1`, user-event `14.6.1` and `@types/node: 22.20.3` | reuse actual Web test/typecheck conventions, not a separate build        |
| provenance only | `shadcn: 4.24.1` (Node >=20.18.1)                                                                                                                                                                                                                      | no CLI installation or runtime dependency in E1                          |
| transitive only | `@tailwindcss/oxide: 4.3.5`, `@tailwindcss/node: 4.3.5`, CVA's clsx dependency and Base UI internals                                                                                                                                                   | resolve native dependency graph; no direct duplicate dependencies        |

Six new direct external runtime/build dependencies, existing test/React pins reused. MIT except CVA Apache-2.0; preserve applicable notices. Base UI 1.9.0's declared React/DOM peers include React 19.3; its tagged manifest marks date-fns, @date-fns/tz and @types/react optional (https://github.com/mui/base-ui/blob/v1.9.0/packages/react/package.json, blob `cc11ccddc8af185c3c3d28c45195ef955ace1ffd`). Date libraries are not required for Button. `cn` Node >=22, Oxide >=20, Base UI >=14; Node 24.19 meets those declared constraints. PostCSS 8.5.34 meets both its engine and plugin range. Exact `cn` export behavior still requires G03/G04, not inferred from its version number; upstream changelog documents direct `cn` import (https://ui.shadcn.com/docs/changelog/2026-09-cn). No license scan or advisory/security clearance implied. Retain all exact integrity values in lock reconciliation; do not add date libraries, Lucide, tw-animate-css, shadcn/tailwind.css, a direct clsx or tailwind-merge solely because the broad registry index lists them. TanStack Query and React Hook Form remain deferred. No new install-script allowance: inspect resolved native Linux x64 package and frozen install under the current pnpm policy; fail on missing binary, blocked indispensable script, unsupported peers or invalid export. Do not silently allow builds, add native toolchain, replace binaries, change peer pins or fetch alternate versions. These are construction proof/stop conditions, not authority to install now. Serialize manifest and lock work with MONO; reuse landed native catalog entries for matching exact pins; keep the six new direct pins literal unless a later authorized shared-version decision requires catalog entries. Preserve pruned install proof.

### Frozen source and explicit adaptations

The Button/Card bodies in the receipt are the exact CSS-expanded Base Nova registry response, not the upstream template with `cn-*` style placeholders. Copy only those two, preserving the MIT copyright and permission notice in `packages/web/design-system/LICENSE.shadcn` (full license in receipt). No generator invocation or config is necessary to copy these source-owned files. The style index is broader than this consumer; its `tw-animate-css` and `shadcn/tailwind.css` imports are not copied. The single non-native `cn-font-heading` in CardTitle is replaced by `font-sans`, since E1 has no independent heading typeface. Use `import type * as React from 'react'` for Card's type-only use. Card stays server-compatible; normal React/TS component API. Retain component data slots and variants. Public named exports remain Button, Card, CardHeader, CardContent; use semantic h1 in real screens. Do not spread an entire registry catalogue into the new workspace. Future CLI runs are a distinct authoring decision with scoped config/export changes and no unreviewed overwrite.

Button gets explicit `'use client'` at its own module only (Base UI's exact Button already has that directive; https://github.com/mui/base-ui/blob/v1.9.0/packages/react/src/button/Button.tsx). The root barrel stays unmarked. Important type-level correction: Base UI 1.9.0 supports state-dependent `className`, whereas CVA 0.7.1 ClassValue is CLSX.ClassValue, not a callback. See https://github.com/mui/base-ui/blob/v1.9.0/packages/react/src/internals/types.ts (blob `b8cd7a0331b9f428070b3ff4be81a1e0865ae63b`) and https://github.com/joe-bell/cva/blob/v0.7.1/packages/class-variance-authority/src/types.ts (blob `9161419ab90df03bb32dea571db906c64a036e61`). Do not pass the callback into CVA or silently coerce it. Preserve native Base UI state callback and other props. Exact replacement of the registry `className={cn(buttonVariants({ variant, size, className }))}` expression:

```tsx
className={
  typeof className === 'function'
    ? (state) => cn(buttonVariants({ variant, size }), className(state))
    : cn(buttonVariants({ variant, size }), className)
}
```

This is a small composition correction, not a new wrapper/runtime or a change to event semantics. Remove the base `outline-none` so the strong global native focus outline is not suppressed; remove the default translucent focus ring as the sole indicator (`focus-visible:ring-3 focus-visible:ring-ring/50`), retain `focus-visible:border-ring` and other variant semantics. Replace base `transition-all` with `motion-safe:transition-colors`, and `active:not-aria-[haspopup]:translate-y-px` with `motion-safe:active:not-aria-[haspopup]:translate-y-px`. Auth actions use the actual native button, explicit type and disabled, not `render` to anchor/div, not `focusableWhenDisabled`; preserve synchronous operation guards and existing auth error/navigation behavior. Base UI native button type/keyboard/disabled behavior confirmed in tagged `useButton.ts` (https://github.com/mui/base-ui/blob/v1.9.0/packages/react/src/internals/use-button/useButton.ts), not browser tested. Test string class override and callback (including disabled state), class merge with caller dimensions, forwarded type/ref and disabled interaction; Next server mount must prove no accidental client-only conversion of Card/screen. No `any`, type assertion or dependency downgrade to hide mismatch.

### Exact CSS baseline

Host `postcss.config.mjs` default export `{ plugins: { '@tailwindcss/postcss': {} } }`; host entry in section 3 imports Tailwind with explicit source scanning and `@offscreen/design-system/theme.css`. Theme owns the following native token mapping. Preserve all registry utility classes used by the selected components, but no broad preset/animation stylesheet. A future palette can override the variables without changing components.

```css
:root {
  color-scheme: light;
  --background: #fafafa;
  --foreground: #171717;
  --card: #ffffff;
  --card-foreground: #171717;
  --primary: #262626;
  --primary-foreground: #ffffff;
  --secondary: #f5f5f5;
  --secondary-foreground: #262626;
  --muted: #f5f5f5;
  --muted-foreground: #525252;
  --accent: #f5f5f5;
  --accent-foreground: #262626;
  --border: #d4d4d4;
  --input: #737373;
  --ring: #1d4ed8;
  --link: #1d4ed8;
  --destructive: #b91c1c;
  --radius: 8px;
}

@theme {
  --font-sans:
    ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI',
    sans-serif;
}

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-link: var(--link);
  --color-destructive: var(--destructive);
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
}

@custom-variant dark (&:is(.dark *));

@layer base {
  body {
    margin: 0;
    font-family: var(--font-sans);
    font-size: 1rem;
    line-height: 1.5;
    color: var(--foreground);
    background: var(--background);
  }
  :where(a, button):focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: 2px;
  }
  @media (forced-colors: active) {
    :where(a, button):focus-visible {
      outline-color: Highlight;
    }
  }
}
```

Links explicitly styled `text-link underline underline-offset-4`. `border-input` for outline controls. Auth Button consumer uses `h-auto min-h-11 w-full whitespace-normal py-2`; verify class merging and actual touch/focus behavior rather than claiming CSS computed from tokens. In narrow widths, Card's padding must leave space for the offset outline despite its overflow-hidden class. Prove long email wraps, screen has no overflow, normal and forced-color focus remains visible, no unwanted OS-dark style, and reduced-motion behavior. No generic layout, global loading animation, icon or theme provider. Representative sources and exact pins fixed; normalization only for format and named adaptations. The actual generated CSS, transitive peer resolution, cold build, source-package imports, browser behavior and pruned install remain G03–G05, NOT RUN.

Professional references: https://ui.shadcn.com/docs/installation/manual, https://ui.shadcn.com/docs/monorepo, https://ui.shadcn.com/docs/theming, https://tailwindcss.com/docs/detecting-classes-in-source-files, https://tailwindcss.com/docs/installation/using-postcss, https://nextjs.org/docs/app/api-reference/config/next-config-js/transpilePackages, https://nextjs.org/docs/app/getting-started/server-and-client-components, https://tanstack.com/query/latest/docs/framework/react/guides/advanced-ssr. Native source and metadata meet the design-level dependency selection gate, with no framework competition or new runtime services. Freeze candidate after persistence; independent review may challenge these decisions. No claim of tested package compatibility or qualification.

## 6. Coordination, proof and scope gates

MONO A2 selected in OWNER-ACCEPTANCE.md and AB-REVIEW.md. Impact refresh at `c65aca2d6cf5fb8e7a5d1efd5a2b9bf90fe3e466`: `eslint.config.mjs` now applies React/Query rules to apps/web and packages/web/authn, Next rules only to apps/web, and native restricted imports to authn-web source. The obsolete `/api/web/v1` rule is removed. `scripts/repo-tools/web-lint-negatives.mjs` exercises production rules via synthetic stdin filenames and exact diagnostics. Archived MONO-D01-02 CHANGE.md reports source acceptance at `d3f0ef84a`, lint:web and 134 cases PASS, independent source acceptance 2026-12-04. These are reported predecessor results, not a UI-D01 rerun. Preserve H03 correction and per-file positive/negative diagnostics; extend the explicitly enumerated authn-web paths to design-system and test its real filenames, including forbidden backend/Node/server-only import and reexport cases plus React/Query coverage. New design-system must be covered by same production Web-family React/Query and forbidden browser-import rules (no Next page rules inside library). Direct checks do not claim transitive closure (MONO C held). Test browser negative `@offscreen/authn` root, DB/provider/Node/server-only import, positive schema import and correct design-system exports under real production rules. Preserve Next server-only runtime boundary and inspect actual build/client output for forbidden imports/secret canaries (no actual secret). No transitive graph framework commissioned. MONO B1 catalog normalization is source-accepted and its native prune/install receipt is recorded; B2 task changes remain an assumption until landed; add design-system JIT test/typecheck with correct task dependency, no synthetic build or transit task, verify authn-web test depends on source and cache invalidation. Existing `packages/web/*` glob needs no edit. Check package inventory and affected selection/source closure with MONO at promotion. Existing Dockerfile uses `turbo prune @offscreen/web --docker`, frozen install, build, copies static and public; prove new workspace and CSS sources included in pruned tree, generated static CSS contains representative classes from both packages, no hidden dependency on full repo. Preserve all WEB native and final image gates. DEV host remains Next dev, verify edits to a design-system component and theme cause HMR without restart or API/DB extra services; no change to default Postgres-only loop. AUTHZ/ENT: API authoritative; only capability/resource projection may disable/hide controls, never authorize; direct denial handling cannot be confused with login loss, don't retry forbidden commands or expose private cached content. WIKI: canonical promotion after ratification, no edits now. Coordination is recorded interface proposal, not claim other designers accepted it.

| Proof gate                  | Discriminating acceptance                                                                                                                                                                                                                                                                                                                                                                                                             | Level                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| G01 version/registry freeze | owner-native exact metadata, frozen expanded Button/Card and style registry receipt, exact direct pins, optional peer and Base UI/CVA source analysis, selected CSS and source adaptations                                                                                                                                                                                                                                            | resolved at design-evidence level; runtime proof NOT RUN |
| G02 integration custody     | refresh main, MONO A2 source independently accepted, extend its real production rule scope and H03 proof to design-system; B1 landed: reverify effective catalog pins and B2 actual standing, no concurrent manifest/lock edits; new design-system closure and native direct negative proof                                                                                                                                           | before dispatch / bounded construction                   |
| G03 source tests            | existing authn-web and Web tests retained; one native button action per pending click/keyboard activation; deferred success and error/throw retry; sign-out never navigates on failure, stays until success; exact callback flag; semantic headings/links, primitive forwarding/disabled/type/ref, string and state-dependent className, no duplicate native click, actual utility override; no tests against private component state | provider-free Vitest/Testing Library                     |
| G04 cold native build       | clean resolved deps, `pnpm --filter @offscreen/design-system typecheck` and `test`, `pnpm --filter @offscreen/authn-web typecheck` and `test`, Web typecheck/test and native dependency build route (reconcile actual MONO task names); actual Next build and pruned frozen install, CSS import/scan/classes from design-system and authn-web, no extra Next rewrite/API/backend, no browser server imports, no hydration warnings    | downstream construction/qualification, no proof now      |
| G05 real browser baseline   | narrow 320/375px and wide 1280px, zoom/reflow 200%, long email and callback error, keyboard Tab/Enter/Space, focus after failed action, visible status/alerts, disabled and retry, contrast actual states/forced colors/reduced motion, no overflow/nested main. Local mocked/auth fixture is provider-free; no actual OAuth/production operation; distinguish offline browser from native session acceptance                         | downstream authorized browser witness                    |
| G06 future query activation | real consumer, DTO and authority, query cache scope, identity races/reversed responses, 401/403 and unknown outcome, no mutation replay or optimistic irreversible effect; SSR isolation/hydration real proof                                                                                                                                                                                                                         | held, not E1 implementation                              |

Use a small native browser fixture/mock route in authorized disposable test environment where existing verification supports it. No fake product API added to production, no actual OAuth, no paid calls, no secret, no production deployment. Existing Playwright/browser proof availability must be checked, not assumed; no blanket browser framework install solely for this design. If browser tool unavailable, keep G05 explicitly NOT RUN, do not claim accessibility/production acceptance from happy-dom or build alone. Source-ready proof and eventual native acceptance are distinct. All existing WEB residuals remain owned by foundation closure.

Construction sizing hypothesis (not packet/commission): one small serial E1 Change after defense/ratification, or two if shared manifest custody requires independent first integration. T01 package + frozen registry source/tokens/PostCSS, T02 authn and neutral host composition, T03 focused tests + integration/build evidence; separately authorized browser/prune witness as applicable. One inexpensive executor; no multi-agent swarm. Exact pins and source adaptations selected now; exact write scope, task anchors and proof commands freeze after independent review and owner ratification. No unrelated policy promotion or source edits in this handoff. No new runtime service.

## 7. Future changes and self-defense

| Future scenario                | Changes then                                                                                                                                                 | Stable from E1                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Narrative and player decisions | story-web screen and API DTO/commands, server-authorized accepted/pending/result semantics, revision fencing                                                 | theme, native buttons, server/client boundary, feature package isolation           |
| Historical journal             | new capability or story subfeature, semantic chronological list, immutable revision-specific queries                                                         | same composition and query identity conventions                                    |
| Library/document editing       | library-web screen, editor chosen for actual requirements, local draft, optimistic concurrency/explicit save/conflict; never autosave paid effect from mount | forms, errors, focus, URL and server ownership; no E1 editor                       |
| Long operation progress        | operation id/status DTO, query polling or transport chosen at scale, accessible status and safe terminal states                                              | native pending/error presentation, no browser job dispatch on refresh              |
| Media                          | feature-specific media DTO and authorized URL, alt text, layout dimensions, load/error, reduced-motion controls                                              | responsive semantic layout and tokens; no direct provider/object-store credentials |
| Larger app                     | authenticated layout composes genuine navigation, add shared layout primitive if second feature needs one; split feature package only when meaningful        | feature ownership, root server layout, one design-system source                    |

Alternatives compared: app-local CSS is smaller for one screen but violates selected shared ownership once actual primitives shared across the two screens; full design-system catalog and app shell would create empty surface and design obligations; native shadcn source avoids custom primitive runtime and separate build. Query cache is conventional for repeated server data, but current SSR identity already has sufficient authority and request cache; activating Query now duplicates identity and adds cache-lifetime risk with no consumer. Native forms suffice until genuine editable form complexity. No custom data layer required. A shared neutral token layer and two primitives are the smallest useful abstraction; could reverse Card choice if generated footprint or code exceeds value and a plain semantic div is sufficient, without changing token/feature boundary. Contrast/keyboard/reflow and actual cold build can falsify the proposed implementation. `frontend-state-and-async` sections 1–5 consulted: ownership/lifetime, stale result identity and optimistic rollback; chosen local state + SSR now, native query later, no global store. `frontend-engineering` skill and actual WEB, MONO decisions used; current upstream docs support mechanism, not version-matched execution. Source evidence read only. G01 is resolved for design evidence; the author proposes the bounded E1 for independent review after this candidate is published and its exact SHA verified. Source installation, build, accessibility, browser and pruned release proof remain G02–G05, and future query activation G06 remains held. No owner decision requested before independent verdict; then owner decision briefing and ratification, canonical promotion and implementation-ready planning. No architecture acceptance is inferred from this author assessment.
