# Web stack conventions | Next.js, React, UI packages, styling, state, forms

**Standing:** repository convention, 2026-12-03 ([conventions renewal](../../work/sessions/entries/2026-12-03/repo--engineering-conventions--6b0d3e2a9c4f4e1b8a7d5c3f2e1a9b04.md)). **Load when** writing, planning or reviewing `apps/web` or a `packages/web/*` package. Placement laws: [apps/web](architecture-boundaries.md#appsweb--a-conventional-nextjs-foundation) and [web family](architecture-boundaries.md#the-web-family--browser-side-packages-owner-decision-2026-12-03). Tiers **B/D/A**: [definitions](code-quality.md#convention-tiers). Selected design: [WEB-D01](../../work/designs/archive/web-app-foundation/README.md) wins on its specific contracts. Deeper reasoning: [frontend state and async](../knowledge/frontend-state-and-async.md), [frontend-engineering](../skills/frontend-engineering/SKILL.md), [player-experience-design](../skills/player-experience-design/SKILL.md).

Stack: Next.js 16 App Router (`proxy.ts`, formerly middleware), React 19, Zod 4, Vitest + Testing Library. Tailwind CSS v4, shadcn/ui (Base UI) and TanStack Query v5 are selected (owner decision 2026-12-03: adopt the mainstream choice); install each in its ratified foundation or first real consumer Change, not speculative future activation. E2 shared UI/Storybook construction is explicitly ratified; TanStack Query activation remains subject to the G06 proofs.

## Route files (`apps/web/app/`)

- **(B)** Route files hold URL, params, rendering/caching policy, metadata, access and composition only ([law](architecture-boundaries.md#appsweb--a-conventional-nextjs-foundation)). Use Next's file conventions by name: `layout.tsx`, `page.tsx`, `loading.tsx`, `error.tsx`, `not-found.tsx`, `route.ts`, `(group)` folders for shared layouts, `_private` folders for colocated non-route files.
- **(B)** Access is checked where data is read, not only in `proxy.ts`. Proxy checks are optimistic and cookie-only (no database or API calls); every page, Server Action and route handler that returns protected data re-checks the session ([Next auth guide](https://nextjs.org/docs/app/guides/authentication)).
- **(D)** No second backend in Next: Web has no SQL (DB-D01). Server-side reads call the API over HTTP from `server-only` modules; Server Actions and route handlers are thin adapters (authorize, parse, call, return a minimal result).

```tsx
// app/(authenticated)/stories/[storyId]/page.tsx
import { requireUser } from '@/src/server/session';
import { StoryScreen } from '@offscreen/story-web';
import { LibraryPicker } from '@offscreen/library-web';

export default async function StoryPage({
  params,
}: {
  params: Promise<{ storyId: string }>;
}) {
  await requireUser();
  const { storyId } = await params;
  return (
    <StoryScreen
      storyId={storyId}
      aside={<LibraryPicker storyId={storyId} />}
    />
  );
}
```

## Web package shape

`web/*` packages are **just-in-time internal packages** (Turborepo): `exports` point at TypeScript source, Next compiles them, no build step (WEB-D01 selects this and lists them in `transpilePackages`).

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
  test/story-screen.test.tsx

packages/web/design-system/               # @offscreen/design-system
  src/
    components/button.tsx                 # primitives (shadcn-generated source when selected)
    # E2 adds the ratified named families in coherent construction increments.
    components/card.tsx                   # source-owned Base Nova Card; direct cn import
    styles/theme.css                      # tokens (@theme), imported by apps/web globals.css
    index.ts                              # curated named public exports, no root use-client
  stories/                               # E2 synthetic component stories outside production scan
  .storybook/                            # E2 package-local React/Vite workshop
  test/
```

- **(D)** Folder names here are the React community's: `screens/`, `components/`, `hooks/` (when more than two), `queries.ts`. Start flat; add a folder when it holds several files.
- **(B)** Browser-reachable modules never import server packages, `server-only` modules, `node:*` or secrets (lint-enforced in `apps/web`; extend the same restrictions to `packages/web/*` when the first one is created). Server-only modules start with `import 'server-only'`.
- **(D)** Capability UI stays in its `-web` package; only product-neutral primitives and tokens go to `design-system`. Reuse across real capability/host consumers justifies the [ratified E2 inventory](../../work/designs/open/ui-foundation/E2-INVESTIGATION.md#component-families-and-public-contract): 31 named neutral families including E1 Button/Card, and demand-gated Context Menu, Resizable Panel and Tree. Additional families require real reuse or necessary native interaction; feature-specific behavior remains feature-owned. No premature changes to in-flight feature assignments: actual adoption is the P5 successor. The design system has no Next, capability/domain/identity schema, API, authorization, store or server dependency; apply its own stricter direct-import lint rule rather than inheriting capability schema allowances (UI-D01-R01-M02).

## Components

- **(D)** Function components, named exports, `PascalCase` names, `kebab-case` files. Props are a `type <Name>Props`; destructure in the signature; accept `className` and `children` where composition makes sense; prefer composition (`children`, slots as props) over boolean-flag explosions.
- **(D)** Server Components by default. `'use client'` only on the interactive leaf, and pass it only serializable, minimal props (IDs and display fields, never whole server records or secrets).
- **(D)** Every component that shows remote data renders four explicit states: **loading** (skeleton or `loading.tsx`/Suspense), **error** (message + retry, `error.tsx` at route level), **empty** (what to do next), **populated**. No silent `null` for errors.
- **(B) Accessibility:** semantic HTML first (`button` for actions, `a`/`Link` for navigation, `label` for every input, headings in order); interactive widgets follow the [WAI-ARIA APG](https://www.w3.org/WAI/ARIA/apg/) pattern, normally by using the design-system primitive rather than hand-rolling focus management; full keyboard operation; visible focus; async status announced (`role="status"`/`aria-live`, `role="alert"` for errors); text contrast WCAG AA; respect `prefers-reduced-motion`.
- **(D)** Responsive by default: mobile-first layout, no fixed pixel widths for content, test at a narrow and a wide viewport.

## Styling — Tailwind CSS v4 + shadcn/ui

- **(D)** **Tailwind CSS v4** with CSS-first configuration: host `apps/web/postcss.config.mjs` uses native `@tailwindcss/postcss`; `app/globals.css` imports Tailwind with `source(none)`, the selected Base Nova build-only CSS (`tw-animate-css`, `shadcn/tailwind.css`) and the explicit `@offscreen/design-system/theme.css` export, then registers actual app and workspace source directories with `@source`. Semantic values live once in `design-system/src/styles/theme.css` (`:root` + `@theme inline`); use semantic surface/foreground, input, focus, link and paired status roles, not raw palettes. E2 ratifies neutral system-preference light/dark via native CSS, readable system typography, compact/comfortable controls, visible focus, forced colors and reduced motion; preserve E1 44px auth targets. Platform status, focus, accessibility and portalled controls never inherit scene-local expression. No second compiler, new stored preference or runtime theme manager. E1 is the currently realized light-only baseline; E2 source and P1–P4 qualification remain outstanding. [Ratified theme and proof](../../work/designs/open/ui-foundation/E2-INVESTIGATION.md#theme-and-density).
- **(D)** **shadcn/ui** source-owned expanded Base Nova components in `packages/web/design-system`, on **one** primitive library: Base UI 1.9.0. E2 keeps E1 Button/Card and uses reviewed exact registry source acquisition (record bytes/hash, MIT provenance, dependency closure and local delta); no unattended overwrite, full starter, production generator config or compatibility layer. Use `class-variance-authority`, direct `cn` and one Lucide vocabulary; preserve native state-dependent className, ref, render and event/value contracts where exposed. Curated named root component exports and `./theme.css`; no wildcard or callable client helper across RSC. Keep static markup server-compatible; only actual interactive leaves client. Native links for navigation. [Ratified E2 scope and proof](../../work/designs/open/ui-foundation/E2-INVESTIGATION.md).
- **(B)** One styling system. No CSS-in-JS runtime, no second component library, no per-feature theme. Scene-local expression must preserve the canonical [player visual-system requirements](../../docs/product/experience/design-system-and-expression.md).
- **(D)** E2 package-local Storybook 10.6.10 (`@storybook/react-vite`, `@storybook/addon-a11y`) is dev-only, with `stories/` outside `src`, same theme and native Tailwind compilation, synthetic data and separate static build/browser proof. No incompatible addon-vitest with current Vitest 3.2.7, production story routes, private data or browser download on ordinary install. Preserve native unit runner; actual selected host, prune, HMR, accessibility and AuthN proof P1–P4 required; P5 adoption is separately commissioned. E2 does not activate or waive G06.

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
- **(B)** No `useEffect` for derived values, data fetching or event logic ([you might not need an effect](https://react.dev/learn/you-might-not-need-an-effect)); effects synchronize with external systems (subscriptions, DOM APIs) and clean up.
- **(D, with TanStack Query)** One `queryOptions` factory per feature in `queries.ts`; keys go generic → specific: `['story', 'list', { cursor }]`, `['story', 'detail', storyId]`. Set a deliberate `staleTime` (defaults are 0 ms stale, 5 min gc, 3 retries, refetch on focus). Mutations invalidate or update the affected keys on success; optimistic updates only with rollback on error and settle-time invalidation. With SSR: a new `QueryClient` per request on the server and a stable client per server-confirmed authenticated scope, including the canonical opaque session-incarnation tag (not just user ID; never raw credentials). Optional successful prefetch via `dehydrate(queryClient)` and `<HydrationBoundary>`. Cancel/clear old private cache and drafts on scope departure, fence delayed results, no cross-scope placeholder, and guard commands with the canonical incarnation admission before effect; distinguish 401, 403 and transient errors. Ordinary private reads start at 30 s staleTime, consume cancellation with a bounded lifetime, and retry at most one explicitly transient safe GET (never 4xx or malformed responses). Mutation retry defaults false; optimistic updates only for explicitly reversible actions, never permission, money, paid generation or irreversible document commits. Unknown completion is not failure or permission to replay. UI-D01 adds no Query provider, guarded commands or new endpoints (G06); the commissioned Wave VI first-story journey constructs them under its ratified design. Same-user re-login, old tabs, reversed responses, scope transitions and stale-command rejection must be proved before future activation (M01; [identity contract](../../docs/technical/platform/identities-and-access.md)).
- **(B)** No universal client store, no custom data-fetching/caching layer, no API client generator framework; a feature's fetchers are plain `fetch` functions that parse responses with the shared Zod schemas from the server package's `./schemas` export.

```ts
// packages/web/story/src/queries.ts
export const storyQueries = {
  detail: (storyId: string) =>
    queryOptions({
      queryKey: ['story', 'detail', storyId],
      queryFn: async ({ signal }) =>
        storySchema.parse(await getJson(`/api/stories/${storyId}`, { signal })),
      staleTime: 30_000,
    }),
};
```

## Testing

- **(D)** Component and hook tests with Vitest + Testing Library, querying by role/label/text (`getByRole('button', { name: 'Continue' })`), interacting with `user-event`, mocking HTTP with MSW. No snapshot tests of large trees, no tests of internal state.
- **(D)** Critical journeys (sign-in, create story, play a turn) get Playwright tests with user-facing locators and web-first assertions once a deployed-like stack exists.

## Enforcement notes

`eslint.config.mjs` applies React Hooks and TanStack Query rules to `apps/web/**` and `packages/web/authn/**` (Next rules to `apps/web/**` only). Browser code (app feature/shared/lib and the grouped library) is denied direct static imports and reexports of server-only specifiers, including the CACHE, OBJ, DOC, Models and Agents packages; `pnpm lint:web:negatives` proves exact rule IDs through the production config. This is a direct-import rule only, not a transitive graph or bundle guarantee.

## Recognizable anti-patterns (review triggers)

A page with `useEffect` + `fetch` + `useState` loading flags · a `'use client'` at the top of a layout or whole screen without need · copying a query result into context · a `Button` with eight boolean props · `div onClick` · a feature component in `design-system` · prop-drilling through more than ~3 levels where composition (`children`) would remove it · fetching in a client component what the server could pass down · hand-rolled modal focus traps · a "services/api" layer wrapping `fetch` for every endpoint with no added behavior.

## References

[Next.js project structure](https://nextjs.org/docs/app/getting-started/project-structure) · [Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components) · [Data security](https://nextjs.org/docs/app/guides/data-security) · [proxy.ts](https://nextjs.org/docs/app/api-reference/file-conventions/proxy) · [Turborepo internal packages](https://turborepo.dev/docs/core-concepts/internal-packages) · [Tailwind theme variables](https://tailwindcss.com/docs/theme) · [shadcn/ui monorepo](https://ui.shadcn.com/docs/monorepo) · [shadcn Base UI default](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default) · [TanStack Query defaults](https://tanstack.com/query/latest/docs/framework/react/guides/important-defaults) · [queryOptions](https://tanstack.com/query/latest/docs/framework/react/guides/query-options) · [Advanced SSR](https://tanstack.com/query/latest/docs/framework/react/guides/advanced-ssr) · [useActionState](https://react.dev/reference/react/useActionState) · [WAI-ARIA APG](https://www.w3.org/WAI/ARIA/apg/) · [Testing Library priority](https://testing-library.com/docs/queries/about/#priority) · [Playwright best practices](https://playwright.dev/docs/best-practices).
