# Web stack conventions | Next.js, React, UI packages, styling, state, forms

**Owns:** the repository's conventions for `apps/web` and the `packages/web/*` packages; load it when writing, planning or reviewing them. **Does not own:** the placement laws ([apps/web](architecture-boundaries.md#appsweb--a-conventional-nextjs-foundation), [web family](architecture-boundaries.md#the-web-family--browser-side-packages)), the convention tiers ([code quality](code-quality.md#convention-tiers)), or the deeper reasoning ([frontend state and async](../knowledge/frontend-state-and-async.md), [frontend-engineering](../skills/frontend-engineering/SKILL.md), [story-experience-design](../skills/story-experience-design/SKILL.md)).

Stack: Next.js 16 App Router (`proxy.ts`, Next.js 16's name for middleware), React 19, Zod 4, Vitest + Testing Library, Tailwind CSS v4, shadcn/ui (Base UI) and TanStack Query v5, at the versions pinned in the [workspace catalog](../../pnpm-workspace.yaml). Install a selected library with its first real consumer, not for speculative future use.

## Route files (`apps/web/app/`)

- **(B)** Route files hold URL, params, rendering/caching policy, metadata, access, the initial server read and screen composition only ([law](architecture-boundaries.md#appsweb--a-conventional-nextjs-foundation)). Feature screens, hooks and behavior stay in the owning `packages/web/*` package. Use Next's file conventions by name: `layout.tsx`, `page.tsx`, `loading.tsx`, `error.tsx`, `not-found.tsx`, `route.ts`, `(group)` folders for shared layouts, `_private` folders for colocated non-route files. The current story route below is the concrete shape; do not invent another route abstraction.
- **(B)** Access is checked where data is read, not only in `proxy.ts`. Proxy checks are optimistic and cookie-only (no database or API calls); every page, Server Action and route handler that returns protected data re-checks the session ([Next auth guide](https://nextjs.org/docs/app/guides/authentication)).
- **(D)** No second backend in Next: Web has no SQL ([security boundaries](../../docs/system/security-boundaries.md#secrets-and-credentials)). Server-side reads call the API over HTTP from `server-only` modules; Server Actions and route handlers are thin adapters (authorize, parse, call, return a minimal result).
- **(D)** A route file may import its own host through the existing `@/*` alias (`@/src/server/session`) instead of a deep relative path. Imports from another workspace package use that package's declared exports. Do not reach into another package's private source, and do not add a new alias for this.

```tsx
// app/(authenticated)/stories/[storyId]/page.tsx
import { NowScreen } from '@offscreen/story-play-web';
import { loadStoryView } from '@offscreen/story-play-web/server';
import { apiRequest } from '@/src/server/api-request';
import { requireUser } from '@/src/server/session';

export default async function NowPage({
  params,
}: PageProps<'/stories/[storyId]'>) {
  const { storyId } = await params;
  const { id, ownerTag } = await requireUser();
  const initial = await loadStoryView({
    ...(await apiRequest()),
    ownerTag,
    storyId,
  });
  return (
    <NowScreen
      key={storyId}
      storyId={storyId}
      userId={id}
      ownerTag={ownerTag}
      initial={initial}
    />
  );
}
```

## Web package shape

- **(B)** The package's requirement set names every folder and file with its job, allowed imports and what it must not hold, before the code ([file list](service-structure.md#the-file-list)). The kinds are the ones in the table below; there is no other.

`web/*` packages are **just-in-time internal packages** (Turborepo): `exports` point at TypeScript source, Next compiles them (each is listed in `transpilePackages`), no build step.

- **(D)** When a web package is activated in the host, reconcile its `apps/web` dependency, its `transpilePackages` entry and its Tailwind `@source` together. Leave a package out of all three until it is actually activated. Do not add a discovery script, a CSS generator or a second compiler.

```text
packages/web/story/                       # @offscreen/story-web
  package.json                            # "exports": { ".": "./src/index.ts" }; react/next as peerDependencies
  src/
    index.ts                              # exports screens and the few reusable components
    screens/story-screen.tsx              # what a page mounts
    components/scene-view.tsx             # feature components, kebab-case files, PascalCase exports
    components/choice-list.tsx
    queries.ts                            # queryOptions factories and fetchers for this feature
    use-submit-choice.ts                  # a mutation hook, when one exists
    screens/story-screen.spec.tsx         # every file with logic has its spec beside it
  test/public/exports.test.ts             # the package's exports; test/ also holds setup and fixtures

packages/web/design-system/               # @offscreen/design-system
  src/
    components/button.tsx                 # primitives (source-owned shadcn Base Nova)
    # the other primitive families live beside Button and Card
    components/card.tsx                   # source-owned Base Nova Card; direct cn import
    styles/theme.css                      # tokens (@theme), imported by apps/web globals.css
    index.ts                              # curated named public exports, no root use-client
  stories/                               # synthetic component stories, outside the production scan
  .storybook/                            # package-local Storybook (React/Vite)
  test/
```

- **(B)** Each file is one kind, and does only that:

| File                                     | Its one job                                                                                                                                            | Must not                                                                      |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `screens/<name>-screen.tsx`              | What a page mounts: reads its data, decides which state to show and arranges components                                                                | Parse a response, build a request, or hold markup a component could own       |
| `components/<name>.tsx`                  | Shows its props and reports what the person did; it may link to a page. A part that loads by itself, such as one page of a list, may read its own data | Read the route (its parameters or query), or read data its screen already has |
| `use-<name>.ts`                          | One stateful behavior that outgrew its component: a command, a subscription                                                                            | Return markup, or hold a decision that needs no React (a plain module)        |
| `queries.ts`                             | The feature's query options, cache keys and requests, each answer parsed by its schema                                                                 | Hold state or wording                                                         |
| `wire.ts`                                | Schemas of answers the owning package does not export                                                                                                  | Repeat a schema the package exports                                           |
| `<name>-client.ts`                       | The one way to a server or a vendor's browser library: sends, sets the deadline and headers, and answers a parsed value or a typed error               | Know one feature's addresses, wording or state                                |
| `<topic>.ts` (`money.ts`, `refusals.ts`) | Pure functions of one named topic, with the wording and constants they use                                                                             | Use React, the network or the clock                                           |
| `server/<name>.ts`                       | A server-only read or check for a route; starts with `import 'server-only'`, which its `index.ts` therefore does not repeat                            | Be imported by browser code                                                   |
| `<name>.types.ts`, `<name>.styles.ts`    | Shared types; shared class names                                                                                                                       | Hold logic                                                                    |
| `index.ts`, `server/index.ts`            | The package's exports                                                                                                                                  | Hold anything but exports                                                     |

- **(B)** Every one of them except the last two rows has its spec beside it ([where a test file sits](testing.md#where-a-test-file-sits)). Files that carry another name today, such as `request.ts` in `web-http` and the screens in the root of `authn-web`, are renamed or moved to their kind when their package changes over.
- **(D)** Folder names here are the React community's: `screens/`, `components/`, `hooks/` (when more than two), `queries.ts`. Start flat; add a folder when it holds several files.
- **(B)** Browser-reachable modules never import server packages, `server-only` modules, `node:*` or secrets (lint-enforced in `apps/web`; extend the same restrictions to `packages/web/*`). Server-only modules start with `import 'server-only'`.
- **(D)** Capability UI stays in its `-web` package; only product-neutral primitives and tokens go to `design-system`. Its [public contract](../../packages/web/design-system/README.md#public-contract) lists the neutral families; Context Menu, Resizable Panel and Tree are demand-gated. Additional families require real reuse across capability or host consumers, or a necessary native interaction; feature-specific behavior remains feature-owned. Adopting primitives in existing features is its own work: do not fold it into unrelated in-flight issues. The design system has no Next, capability/domain/identity schema, API, authorization, store or server dependency; apply its own stricter direct-import lint rule rather than inheriting capability schema allowances.

## Components

- **(D)** Function components, named exports, `PascalCase` names, `kebab-case` files. Props are a `type <Name>Props`; destructure in the signature; accept `className` and `children` where composition makes sense; prefer composition (`children`, slots as props) over boolean-flag explosions.
- **(D)** Server Components by default. `'use client'` only on the interactive leaf, and pass it only serializable, minimal props (IDs and display fields, never whole server records or secrets).
- **(D)** Every component that shows remote data renders four explicit states: **loading** (skeleton or `loading.tsx`/Suspense), **error** (message + retry, `error.tsx` at route level), **empty** (what to do next), **populated**. No silent `null` for errors.
- **(D)** Use an existing design-system primitive for an equivalent reusable styled control. The feature package owns product behavior, validation and composition. It does not keep a second implementation of that control's appearance and interaction states.
- **(D)** Native semantic HTML stays when it already expresses the content: links, headings, paragraphs, forms, lists, tables and ordinary layout. Do not add a shared wrapper around that HTML just to increase design-system adoption. Replacing a native `<select>` with the compound Select primitive is a behavior migration (selection, placeholder, missing value, disabled options and keyboard operation), not a rename.
- **(B) Accessibility:** semantic HTML first (`button` for actions, `a`/`Link` for navigation, `label` for every input, headings in order); interactive widgets follow the [WAI-ARIA APG](https://www.w3.org/WAI/ARIA/apg/) pattern, normally by using the design-system primitive rather than hand-rolling focus management; full keyboard operation; visible focus; async status announced (`role="status"`/`aria-live`, `role="alert"` for errors); text contrast WCAG AA; respect `prefers-reduced-motion`.
- **(D)** Responsive by default: mobile-first layout, no fixed pixel widths for content, test at a narrow and a wide viewport.

## Styling — Tailwind CSS v4 + shadcn/ui

- **(D)** **Tailwind CSS v4** with CSS-first configuration: host `apps/web/postcss.config.mjs` uses native `@tailwindcss/postcss`; `app/globals.css` imports Tailwind with `source(none)`, the build-only `tw-animate-css` and the explicit `@offscreen/design-system/theme.css` export (which imports the source-owned `shadcn.css`), then registers actual app and workspace source directories with `@source`. Semantic values live once in `design-system/src/styles/theme.css` (`:root` + `@theme inline`); use semantic surface/foreground, input, focus, link and paired status roles, not raw palettes. The theme provides light and dark schemes, high contrast, reduced motion, no-art and text size in native CSS, driven by the operating system preferences and by the participant's settings, which the host renders as root attributes in the server HTML so there is no flash ([DS-4 to DS-13](../../packages/web/design-system/REQUIREMENTS.md#required-behavior)); preserve the 44px authentication touch targets. Platform status, focus, accessibility and portalled controls never inherit scene-local expression. No second compiler and no client-side theme manager library: settings are account data read on the server, not browser storage.
- **(D)** Reuse the semantic tokens and the existing Tailwind utilities. Use a component variant for a recurring visual purpose. Feature-local classes may express layout and feature-specific dimensions.
- **(D)** **shadcn/ui** source-owned expanded Base Nova components in `packages/web/design-system`, on **one** primitive library: Base UI. Components come from reviewed exact registry source (record bytes/hash, MIT provenance, dependency closure and local delta in the [package README](../../packages/web/design-system/README.md)); no unattended overwrite, full starter, production generator config or compatibility layer. Use `class-variance-authority`, direct `cn` and one Lucide vocabulary; preserve native state-dependent className, ref, render and event/value contracts where exposed. Curated named root component exports and `./theme.css`; no wildcard or callable client helper across RSC. Keep static markup server-compatible; only actual interactive leaves client. Native links for navigation.
- **(B)** One styling system. No CSS-in-JS runtime, no second component library, no per-feature theme. Scene-local expression must preserve the canonical [visual language](../../packages/web/design-system/README.md#visual-language).
- **(D)** Package-local Storybook (`@storybook/react-vite`, `@storybook/addon-a11y`, `@storybook/addon-vitest`), with `stories/` outside `src`, the same theme and native Tailwind compilation, and synthetic data only. Stories are tests: CI runs every story in a real headless browser through Vitest browser mode (Playwright provider), fails on any axe violation of the WCAG 2.2 A and AA rules, runs each story's `play` interaction, and compares a screenshot of each story in both schemes against a committed baseline. A changed baseline is reviewed in the diff like code. Unit tests without a browser stay on the native Vitest runner. The browser is installed by the CI job and by a developer who runs the browser suite, never by an ordinary install. No production story routes and no private data. A change to reusable component behavior keeps a story for each affected state.

## State and data

Choose by who owns the state (React: [choosing the state structure](https://react.dev/learn/choosing-the-state-structure)):

| State                                                       | Owner (D)                                                                                                                                                              |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UI-only (open, hover, draft input)                          | `useState`/`useReducer` in the lowest common component                                                                                                                 |
| Navigable/shareable (filters, tab, page, selected item)     | the URL: `searchParams` in the page, `useSearchParams` + `router.replace` in clients                                                                                   |
| Server data for first render                                | fetched in a Server Component (server-only API call), passed as props or prefetched into the query cache                                                               |
| Server data that the client refetches, paginates or mutates | **D: TanStack Query v5** (the root ESLint config already loads its plugin)                                                                                             |
| Form state                                                  | native `<form action>` + `useActionState` for simple forms; React Hook Form + `zodResolver` (`@hookform/resolvers` ≥ 5.1 supports Zod 4) for complex client-side forms |
| Cross-component client state that is neither of the above   | context in the feature; a store library only with a named reason                                                                                                       |

- **(B)** Server data has one owner on the client: never copy query data into `useState`/context and edit the copy; derive from it.
- **(D)** Ordinary user-edited values stay in component state. Derive the submitted selection from those values. Do not keep a second mutable copy of the same draft. A form library remains only for the complex-form case in the table above.
- **(D)** Write a meaningful application decision as guard clauses. A nested conditional expression is the wrong shape once it combines several rules.
- **(D)** Extract a cohesive pure helper when that makes the decision readable. Do not add a hook, service layer or generic builder that only renames the same steps.
- **(B)** No `useEffect` for derived values, data fetching or event logic ([you might not need an effect](https://react.dev/learn/you-might-not-need-an-effect)); effects synchronize with external systems (subscriptions, DOM APIs) and clean up.
- **(D, with TanStack Query)** One `queryOptions` factory per feature in `queries.ts`; keys go generic → specific: `['story', 'list', { cursor }]`, `['story', 'detail', storyId]`. Set a deliberate `staleTime` (defaults are 0 ms stale, 5 min gc, 3 retries, refetch on focus). Mutations invalidate or update the affected keys on success; optimistic updates only with rollback on error and settle-time invalidation. With SSR: a new `QueryClient` per request on the server and a stable client per server-confirmed authenticated scope, including the canonical opaque session-incarnation tag (not just user ID; never raw credentials). Optional successful prefetch via `dehydrate(queryClient)` and `<HydrationBoundary>`. Cancel/clear old private cache and drafts on scope departure, fence delayed results, no cross-scope placeholder, and guard commands with the canonical incarnation admission before effect; distinguish 401, 403 and transient errors. Ordinary private reads start at 30 s staleTime, consume cancellation with a bounded lifetime, and retry at most one explicitly transient safe GET (never 4xx or malformed responses). Mutation retry defaults false; optimistic updates only for explicitly reversible actions, never permission, money, paid generation or irreversible document commits. Unknown completion is not failure or permission to replay. A command under the no-offline-queue contract sets `networkMode: 'always'` and `retry: false` on that mutation. `retry: false` alone still lets the client pause the mutation and dispatch it when the browser reconnects. Guarded commands and scope handling need tests for same-user re-login, old tabs, reversed responses, scope transitions and stale-command rejection ([identity requirements](../../docs/system/identity-and-access.md#authentication)).
- **(B)** A provider in a layout is not re-keyed by a soft navigation, because Next does not re-render the layout. Every page under `(authenticated)/` wraps its screen in `PageIdentity` with the tag from its own `requireUser`.
- **(D, with TanStack Query)** Order reads with Query's cancellation, not with private counters. A `queryFn` that writes to the cache calls `signal.throwIfAborted()` before the write, in both the success and the failure path. A mutation that chains effects reads `meta.scope` and stops when it is aborted.
- **(B)** A stored record of an unresolved paid operation is parsed with a schema. Unreadable is not absent: keep it, send nothing, say so.
- **(B)** No universal client store, no custom data-fetching/caching layer, no API client generator framework. One small shared native JSON transport, `@offscreen/web-http`, owns Fetch execution, the required owner and content headers, deadlines, cancellation through response-body consumption, JSON decoding and structured HTTP errors. A feature keeps its endpoint functions, the canonical schema it selects, its TanStack Query options, its cache and retry policy, and the meaning of a business error. The shared transport does not acquire React, QueryClient, feature state or a domain dependency. Server cookies and the internal API origin travel only through `@offscreen/web-http/server`. A result is acknowledged only when the expected HTTP status and the caller-supplied schema both match. A failed response to a paid command is not proof that the command was never admitted. A new feature reuses this transport instead of adding another request wrapper.

```ts
// packages/web/story/src/queries.ts
export const storyQueries = {
  detail: (storyId: string, ownerTag: string) =>
    queryOptions({
      queryKey: ['story', 'detail', storyId],
      queryFn: ({ signal }) =>
        requestJson({
          path: `/api/stories/${storyId}`,
          ownerTag,
          signal,
          schema: storySchema,
          problemSchema,
        }),
      staleTime: 30_000,
    }),
};
```

## Testing

- **(D)** Component and hook tests with Vitest + Testing Library, querying by role/label/text (`getByRole('button', { name: 'Continue' })`), interacting with `user-event`, mocking HTTP with MSW. No snapshot tests of large trees, no tests of internal state.
- **(D)** Test query coordination through a `QueryClient` and its observers, never by calling `queryFn` directly.
- **(D)** Critical journeys (sign-in, create story, play a turn) get Playwright tests with user-facing locators and web-first assertions once a deployed-like stack exists.

## Enforcement notes

`eslint.config.mjs` applies React Hooks and TanStack Query rules to `apps/web/**` and `packages/web/authn/**` (Next rules to `apps/web/**` only). Browser code (app feature/shared/lib and the grouped library) is denied direct static imports and reexports of server-only specifiers, including the CACHE, OBJ, DOC, Models and Agents packages. This is a direct-import rule only, not a transitive graph or bundle guarantee.

- **(A)** During implementation review, read the actual consumer source. Look for a duplicated styled control, inconsistent styling, a web package missing from `transpilePackages` or Tailwind `@source`, and a shared wrapper that only renames ordinary HTML. A green test run does not establish that craftsmanship.

## Recognizable anti-patterns (review triggers)

A page with `useEffect` + `fetch` + `useState` loading flags · a `'use client'` at the top of a layout or whole screen without need · copying a query result into context · a second mutable copy of a draft the screen already holds · a nested conditional that is the feature's actual decision · a hook or service whose only job is to hide a few guards · a `Button` with eight boolean props · `div onClick` · a feature component in `design-system` · a second styled checkbox, textarea or field beside the design-system primitive · a shared wrapper around a heading, paragraph, link or list · a deep relative import of the host's own server module from a route file · a private import across workspace packages · a new web package transpiled by Next and omitted from `@source` · prop-drilling through more than ~3 levels where composition (`children`) would remove it · fetching in a client component what the server could pass down · hand-rolled modal focus traps · a second request wrapper beside `@offscreen/web-http` · a paid or admitted command mutation that sets `retry: false` and still uses the default online pause.

## References

[Next.js project structure](https://nextjs.org/docs/app/getting-started/project-structure) · [Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components) · [Data security](https://nextjs.org/docs/app/guides/data-security) · [proxy.ts](https://nextjs.org/docs/app/api-reference/file-conventions/proxy) · [Turborepo internal packages](https://turborepo.dev/docs/core-concepts/internal-packages) · [Tailwind theme variables](https://tailwindcss.com/docs/theme) · [shadcn/ui monorepo](https://ui.shadcn.com/docs/monorepo) · [shadcn Base UI default](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default) · [TanStack Query defaults](https://tanstack.com/query/latest/docs/framework/react/guides/important-defaults) · [queryOptions](https://tanstack.com/query/latest/docs/framework/react/guides/query-options) · [Advanced SSR](https://tanstack.com/query/latest/docs/framework/react/guides/advanced-ssr) · [useActionState](https://react.dev/reference/react/useActionState) · [WAI-ARIA APG](https://www.w3.org/WAI/ARIA/apg/) · [Testing Library priority](https://testing-library.com/docs/queries/about/#priority) · [Playwright best practices](https://playwright.dev/docs/best-practices).
