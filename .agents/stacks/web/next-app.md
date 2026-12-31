# Next.js application | the app, its web packages and their tests

**Owns:** what a Next.js app holds and must not hold, how browser-side packages are cut, and which test each kind of web file has. **Does not own:** how a component, hook or route file is written ([web](stack-web.md)), requests ([web data](web-data.md)) or markup ([web interface](web-interface.md)).

## `apps/web` | a conventional Next.js foundation

Build it as a serious company would build a Next.js App Router app, and nothing more. The principle is [P1](../../../docs/architecture/solution-strategy.md#p1-applications-are-composition-roots); this section is its code-level shape.

**The app owns:** the route tree (`app/` or `src/app/` with `layout.tsx`, `page.tsx`, `loading.tsx`, `error.tsx`, `not-found.tsx`, route groups, `route.ts` handlers), route params, rendering and caching policy, metadata, access boundary (`proxy.ts`/middleware), root providers, the navigation shell, `instrumentation.ts`, health endpoints, `next.config.ts`, environment validation, Dockerfile.

**A page file mounts; it does not implement.** A route is URL + params + rendering policy + metadata + access. A **screen** (editor, forms, lists, interaction, feature state, data loading, hooks, client API usage) lives in a package and is imported by the page. A route file may **compose** public components from more than one `-web` package (for example a story screen beside a library picker), read `params`/`searchParams`, prefetch the screen's data and pass values down as props. That composition is the app's job, because capability packages do not import each other. Length is not the test (pages are usually short); the test is that the file holds no business rule, no fetching logic beyond calling a package's exported loader, and no feature state.

**Forbidden in `apps/web`:** business rules, database access, SQL or Drizzle, provider or AI calls, billing or entitlement calculation, domain state machines, workflow code, a general-purpose component library or design system, hand-rolled data-fetching or caching layers, a custom server, a homemade auth or session framework, generic `lib/`/`utils/`/`helpers/` dumping grounds, and server-only code reachable from a client bundle through a barrel.

**Use the platform:** Server Components by default, `'use client'` only at leaves that need it, route handlers only for the host itself and no Server Actions ([route files](stack-web.md#route-files-appswebapp)), `next/font`, `next/navigation`. Do not rebuild routing, data loading, forms or caching.

**Where UI content lives:** feature screens and design-system components live in the **`web` package family** (next section), never in the app and never in the capability's server package.

## The `web` family | browser-side packages

Screens and UI live in `packages/web/<leaf>/`, as packages **separate from the server package of the same capability**. Server packages stay free of React, JSX, CSS and `'use client'`; the worker, Nest and Temporal bundles never inherit a UI toolchain.

| Package             | Identity                      | Holds                                                                                                                                                                                              |
| ------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `web/design-system` | `@offscreen/design-system`    | Primitives and tokens (buttons, dialogs, form controls, theme). No business meaning, no capability knowledge.                                                                                      |
| `web/<capability>`  | `@offscreen/<capability>-web` | That capability's screens, components, hooks, client state and typed API client usage (e.g. `authn-web`: sign-in, register, reset; `library-web`: library list, document editor, version history). |

**Rules:**

- **Direction and transport** are [P3](../../../docs/architecture/solution-strategy.md#p3-the-browser-side-is-separate).
- **The app only mounts.** `apps/web/.../page.tsx` imports a screen from `@offscreen/<capability>-web` and passes route params. Routes, layouts, metadata and access boundaries stay in the app.
- **Standard stack, no custom UI framework:** React and Next.js conventions, server components where the package is rendered on the server, client components only at interactive leaves, an established styling approach shared through `design-system`. No homemade component framework, state library, form library or data-fetching layer when a standard one exists. The concrete selected libraries, package shape and UI conventions are in [stack web](stack-web.md).
- **Create on demand.** A `-web` package is created when its first real screen exists. A small capability may start as one folder inside an existing `-web` package and split when a second consumer appears. No empty `web/*` placeholders.
- **Workspace:** the family is the `packages/web/*` glob in `pnpm-workspace.yaml`, and the browser and peer-isolation rules of the [dependency rules](../../project/PROJECT.md#commands) apply to every package under it.

## Checklist

Any "no" is a finding.

- Does a page only mount a screen from a `web/*` package?
- Is the screen in a `*-web` package that reaches the backend over HTTP and imports only the browser-safe schemas of the server package?

## Tests by kind of file

**The frontend** (`packages/web/*` and `apps/web`) keeps React's file names, described in [web package shape](stack-web.md#web-package-shape). Every file in its `src/` has its own spec beside it, except the last item's:

- **`screens/*-screen.tsx`:** what a person sees and can do, with the screen's real components and hooks and only the network answered by MSW. One journey for each thing a person can do checks the outcome and that the right request left, not the variants its parts' specs prove.
- **`components/*.tsx`:** rendered with its props (and MSW when it reads its own data): each state it shows, what it asks for and reports back, its accessible name and keyboard use. A component only one file uses, with nothing to prove alone, stays a private function in that file.
- **`hooks/use-*.ts`:** with `renderHook`: each transition, a race between two answers, and cleaning up when it unmounts.
- **`queries.ts`, `wire.ts`, `*-client.ts` and every other plain module:** the request sent, the answer accepted and refused, the deadline, the value calculated. The network is MSW; only the spec of `web-http`'s client replaces `fetch`, because what it hands to `fetch` is what it proves.
- **`server/*.ts`:** its spec starts with `// @vitest-environment node`, because a browser environment drops the cookie it must forward.
- **A primitive of `packages/web/design-system`:** its story, `stories/<name>.stories.tsx`, which runs in a real browser. A spec beside it as well only for behavior we added to it.
- **Focus, layout, contrast and native input that only a real browser shows:** a story, or `*.integration.tsx` in `test/browser/`.
- **Next's own files** (`apps/web/app/**`, and `proxy.ts`, `instrumentation*.ts` and `next.config.ts` in its root): end-to-end tests, because Vitest cannot render an async server component. A spec beside it is allowed for what the file itself decides, such as a redirect. More logic than that moves to `src/`.
- **`index.ts` in any folder, `*.types.ts`, `*.d.ts`:** none of their own. The package's exports are tested in `test/public/`.
