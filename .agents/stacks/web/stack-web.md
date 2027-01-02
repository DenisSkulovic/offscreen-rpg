# Web stack conventions | Next.js, packages, components, state

**Owns:** the shape of `apps/web` and the `packages/web/*` packages: route files, package files, components, hooks, client state and web tests; load it when writing, planning or reviewing them. **Does not own:** server data, commands, streams and the API contract ([web data](web-data.md)); styling, the design system, forms, accessibility, wording and performance ([web interface](web-interface.md)); the placement laws ([apps/web](next-app.md#appsweb--a-conventional-nextjs-foundation), [web family](next-app.md#the-web-family--browser-side-packages)); the convention tiers ([code quality](../../rules/code-quality.md#convention-tiers)); the deeper reasoning ([frontend state and async](../../knowledge/frontend-state-and-async.md)).

Stack: Next.js App Router, React, Zod, TanStack Query, Tailwind CSS, shadcn/ui on Base UI, Vitest with Testing Library, Storybook and Playwright, at the versions pinned in the [workspace catalog](../../project/PROJECT.md#stacks). Install a selected library with its first real consumer. Before you use a Next API, read its page in the documentation shipped with the installed version, `apps/web/node_modules/next/dist/docs/`; most examples online are older.

**One question, one answer.** Where this rule names one way, the second way is a defect even when it works. When a package needs a different way, change the rule first.

## Route files (`apps/web/app/`)

- **(B)** A route file holds URL, params, rendering policy, metadata, access, the first server read and the composition of screens, and nothing else ([law](next-app.md#appsweb--a-conventional-nextjs-foundation)). Screens, hooks and behavior live in the owning `packages/web/*` package. Use Next's file names: `layout.tsx`, `page.tsx`, `loading.tsx`, `error.tsx`, `not-found.tsx`, `route.ts`, and `(group)` folders for a shared layout.
- **(B)** Every page and route handler that returns protected data checks the session itself, close to the read. `proxy.ts` does not decide access, and a layout is not a check: Next does not render it again on navigation. A session read used by a layout and its page is wrapped in React's `cache()`, so one request asks the API once.
- **(B)** Every page under `(authenticated)/` wraps its screen in `PageIdentity` with the tag from its own `requireUser`: the provider in the layout keeps its old value across a navigation.
- **(B)** No Server Actions, and no second backend in Next. The browser calls the API directly at `/api`; a server component reads it over HTTP through a `server-only` module. Next's own route handlers serve only the host: health and browser reports.
- **(D)** Independent server reads start together (`Promise.all`). `redirect()` and `notFound()` work by throwing: call them outside `try`/`catch`.
- **(D)** Type a page with Next's generated `PageProps<'/route'>` and a layout with `LayoutProps<'/route'>`, never by hand: a repeated query parameter arrives as an array.
- **(D)** Each route that reads search parameters has one parser: a plain function in the owning package, given the raw values, that returns a typed result. Server and browser use the same one. For a change only the browser needs, use `history.replaceState` or `pushState`.
- **(B)** `error.tsx` recovers with `retry()`, which reads from the server again. `reset()` only draws the failed answer once more. Each route group with a layout has its own `error.tsx`, so the header survives a failing page.
- **(D)** Every page has a `loading.tsx` inside its route group, below the layout that checks access. A folder that has a page and further pages below it has its own, because Next shows a loading page again only when the address changes directly below its folder. Streaming fixes the status at 200, so where the HTTP status matters the layout above `loading.tsx` makes the same check as well. The page's own check stays, and is the one that protects the data.
- **(D)** Every page has a title. Layouts of private pages set `robots: { index: false }`.
- **(D)** A route file imports its host through `@/*` (`@/src/server/session`), never by a relative path that leaves `app/`. Another package is imported through its declared exports.
- **(D)** `prefetch={false}` on links in a list that can grow long: each visible link costs a server render.

```tsx
// app/(authenticated)/notes/[noteId]/page.tsx
export default async function NotePage({
  params,
}: PageProps<'/notes/[noteId]'>) {
  const { noteId } = await params;
  const { ownerTag } = await requireUser();
  const state = await loadNoteView({
    ...(await apiRequest()),
    ownerTag,
    noteId,
  });
  return (
    <PageIdentity ownerTag={ownerTag}>
      <HydrationBoundary state={state}>
        <NoteScreen key={noteId} noteId={noteId} ownerTag={ownerTag} />
      </HydrationBoundary>
    </PageIdentity>
  );
}
```

## Web package shape

`packages/web/*` are just-in-time internal packages: `exports` point at TypeScript source and Next compiles them. When the host starts using one, add its `apps/web` dependency, its `transpilePackages` entry and its Tailwind `@source` together.

- **(B)** Every package has the same folders. Create a folder with its first file; there is no "small enough to skip it", because that is how four layouts appeared.

```text
packages/web/<feature>/src/
  index.ts          the browser entry: screens and the few parts other packages use
  screens/          what a page mounts
  components/       the parts of a screen
  hooks/            every use-<name>.ts
  server/           server-only reads for route files, with its own index.ts
  testing/          what only other packages' tests import, with its own entry
  queries.ts        query options, keys and requests
  wire.ts           schemas of answers the owning package does not export
  <topic>.ts        plain modules, named for their topic
```

- **(B)** Each file is one kind, and does only that. The package's requirement set names every folder before the code ([folder list](../../rules/service-structure.md#the-folder-list)).

| File                                     | Its one job                                                                                                                                            | Must not                                                                                |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `screens/<name>-screen.tsx`              | What a page mounts: reads its data, decides which state to show, arranges components                                                                   | Parse a response, build a request, hold an effect, or hold markup a component could own |
| `components/<name>.tsx`                  | Shows its props and reports what the person did; it may link to a page. A part that loads by itself, such as one page of a list, may read its own data | Read the route, or read data its screen already has                                     |
| `hooks/use-<name>.ts`                    | One stateful behavior: a command, a subscription, an effect; also the context that hook reads                                                          | Return markup, or hold a decision that needs no React                                   |
| `queries.ts`                             | Query options, cache keys and requests, each answer parsed by its schema                                                                               | Hold state or wording                                                                   |
| `wire.ts`                                | Schemas of answers the owning package does not export                                                                                                  | Repeat a schema the package exports                                                     |
| `<name>-client.ts`                       | The one way to a server or a vendor's browser library                                                                                                  | Know one feature's addresses, wording or state                                          |
| `<topic>.ts` (`money.ts`, `refusals.ts`) | Pure functions of one named topic, with their wording and constants                                                                                    | Use React, the network or the clock                                                     |
| `server/<name>.ts`                       | A server-only read or check; starts with `import 'server-only'`                                                                                        | Be imported by browser code                                                             |
| `<name>.types.ts`                        | Shared types                                                                                                                                           | Hold logic                                                                              |
| `index.ts`, `server/index.ts`            | The package's exports                                                                                                                                  | Hold anything but exports                                                               |

- **(B)** Every file has its spec beside it, except types and exports ([where a test file sits](../../rules/testing.md#where-a-test-file-sits)).
- **(D)** The declared entries are the only barrels. No `index.ts` inside `components/` or `hooks/`, and no file imports its own package's entry.
- **(B)** Browser code never reaches a server package, a `server-only` module, `node:*` or a secret. From a domain package it imports only the browser-safe entry, such as `./schemas`.
- **(D)** Feature UI stays in its feature package. Something goes to `design-system` when it is product-neutral and a second package needs it, or when it is a control that needs careful interaction. The design system imports neither Next nor any capability.

## Components

- **(D)** Function declarations, named exports, `PascalCase` in `kebab-case` files. A file exports one component, named as the file; its private parts sit below it until a second file needs them.
- **(D)** Order in a file: directives, imports, the props, the exported component, then its private parts and helpers. Order in a component: hooks, derived values, handlers, early returns, markup.
- **(D)** Props are an `interface <Name>Props`, destructured in the signature, without `Readonly`. Up to two props may be written inline.
- **(D)** A boolean prop is a bare adjective (`disabled`, `pending`); a local boolean reads `is`, `has` or `can`. An event prop is `on<What>`; the function that receives the DOM event is `handle<What>(event)`; a command without an event is a verb (`retry()`).
- **(B)** Exclusive states are one union, never several booleans, in state, in props and in what a hook returns: `status: 'idle' | 'pending' | 'failed'`, not `pending` beside `failed`.
- **(D)** The states of a whole component are early returns, most exceptional first; a `kind` is a `switch`. Inside markup, show-or-nothing is `condition && <Part />` and a ternary chooses between two real alternatives.
- **(D)** Compose with `children` and named slots. A second boolean that changes appearance means a variant or a slot.
- **(D)** Server Components by default. `'use client'` goes on the file that needs state, effects or browser APIs.
- **(B)** Props that cross to the browser are only the fields shown, never a whole server record or a secret.
- **(B)** A component that shows remote data has a state for each case: loading, refused, failed, empty, populated, and populated while a refresh failed, unless the read is immutable (`staleTime: 'static'`) and so never refreshed ([order](web-data.md#reading)).
- **(B)** Expected failures are values shown in place; only a defect throws. A region that shows long or generated content gets its own boundary (`catchError` from `next/error`), so its defect does not take the page. The boundary hands what it caught to `window.reportError` once: a caught defect reaches the page's error report no other way.

## State and data

Choose by who owns the state:

| State                           | Owner                                                                                                      |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Open, hover, typed text         | `useState` in the lowest component that needs it; `useReducer` when several handlers change the same state |
| Filters, tab, selected item     | the URL                                                                                                    |
| Anything the server knows       | TanStack Query, seeded by the route ([web data](web-data.md))                                              |
| A form's fields                 | [forms](web-interface.md#forms)                                                                            |
| A value many distant parts read | context in the feature; a store library only with a named reason                                           |

- **(B)** Server data has one owner on the client: derive from the query, never copy it into state or context.
- **(B)** Reset a subtree with `key`, set where the screen is mounted. Do not copy a prop into state, and do not reset state in an effect. The one exception is a field whose outside owner updates later, such as the address: it holds what is typed and then follows that owner. A prop read only once is named `initial<What>`.
- **(B)** No effect for a derived value, a fetch, or something the person did; that belongs in render, in Query, or in the handler. An effect synchronizes with something outside React and cleans up.
- **(D)** An effect lives in a hook named for its purpose. The part that must see fresh values without restarting it goes in `useEffectEvent`; never disable the dependency rule.
- **(B)** Rendering only calculates. React may render twice, or throw a render away, so a render writes nothing outside the component: no storage, no module variable, no ref, no cache entry, no timer. That holds for every function it calls, so a read that also writes what was waiting does not belong in a render. Setting the component's own state while rendering is allowed, guarded so that it happens once, and so is filling an empty ref once ([purity](https://react.dev/reference/rules/components-and-hooks-must-be-pure)).
- **(B)** A render reads what can change outside React through a subscription: server data through `useQuery`, storage, online state and media queries through `useSyncExternalStore`. `getQueryData` or `sessionStorage.getItem` in a render shows a value that nothing keeps current. What only the browser knows has no value in the first HTML: keep its room and claim nothing until it was read.
- **(D)** Do not memoize by hand. The exceptions: a calculation measured as slow, a value another hook depends on, a prop of a `memo` component. Work that is slow for every caller, such as drawing a long document, is memoized once, in the component that does it, not by each caller.
- **(D)** The React Compiler stays off. It is stable in Next.js 16 but not its default, and it costs build time and some code in every component ([Next.js](https://nextjs.org/docs/app/api-reference/config/next-config-js/reactCompiler)). Its lint rules are on, so the code stays ready for it. Turn it on when a slow interaction was measured whose cause is rendering, and compare build time, [page weight](web-interface.md#performance) and that interaction before and after.
- **(D)** A hook has one purpose and hides an effect, a subscription, a command or shared logic; do not wrap one `useState` or one `useQuery`. It returns a value or a named object whose type is exported, with commands as verbs and one status. More than about eight members means two hooks.
- **(D)** `React.use(Context)`, `ref` as an ordinary prop, `<Context value>`. `useActionState`, `useFormStatus` and `useOptimistic` are not used: commands go to a separate API through `useMutation`, which owns pending and error.
- **(D)** Client reads use `useQuery` with explicit states, server reads `loading.tsx` or `<Suspense>`. No `useSuspenseQuery`.
- **(D)** Write a decision with several rules as guard clauses, or as a pure function in a topic file.

## Testing

- **(D)** Component and hook tests use Vitest and Testing Library: find by role, label or text, act with `user-event`, answer HTTP with MSW, a new `QueryClient` per case. No snapshots of large trees, no tests of internal state.
- **(D)** Test reads and commands through a `QueryClient` and its observers, never by calling `queryFn`.
- **(D)** If a case would have to fake layout, scrolling, focus or `matchMedia`, it belongs in a real browser: a Storybook case, or an [end-to-end case](../../rules/end-to-end-testing.md).
- **(B)** Each reading component is tested in every state it has, including a refresh that fails after a success.

## Enforcement

`oxlint.config.ts` applies to `apps/web` and every `packages/web/*` package. An exception stands on its line, with the rule's name and the reason.

Everywhere:

- the strict React, React Hooks, accessibility, TanStack Query and Next rules; a query key typed again outside its options, and a disabled dependency rule, are refused too;
- in specs, the Testing Library and jest-dom rules; `fireEvent` where `user-event` can do the same, and a direct call of `queryFn`, are refused;
- the refusal of a Server Action, `dangerouslySetInnerHTML`, `next/image`, `next/font/google`, `useActionState`, `useFormStatus`, `useOptimistic`, a suspense query, and `react-markdown` outside `document-viewer`;
- the refusal of a class name the theme does not know (every palette color included), two classes that conflict, and a deprecated or needlessly long spelling.

In production code, the design system and the transport excepted for what each of them owns:

- `fetch`, `XMLHttpRequest`, `EventSource` and `WebSocket` outside the shared `web-http` package; `confirm`, `alert`, `prompt`, `beforeunload` and `unload` outside the design system's leave warning;
- a raw control (`button`, `input`, `textarea`, `select`, `label`, `dialog`, `menu`), a `<form>` without `noValidate`, a `Button` rendered as a link, and a date formatted outside `LocalTime`;
- a decision or wording from a problem's `title` or `detail`; memoizing by hand; a component written as an arrow function; `Readonly` props;
- a layer (`z-*`), a value in brackets other than a grid template or a viewport size, and a margin, padding, border, corner or text alignment named by left or right.

By kind of file:

- `use<Name>` functions, effects and `useMutation` stand in `hooks/` in a feature package. The design system keeps the shape of its registry source, and `apps/web` has no `hooks/`;
- a plain module directly in `src/` imports neither React nor Next; `index.ts` holds only exports; a file in `server/` imports `server-only`, except its `index.ts`, which needs it only when it exports a module from outside `server/`, as web-http's does; lint does not check that one;
- a page takes its props from `PageProps`, a route file imports its host through `@/`, and `error.tsx` does not use `reset`.

dependency-cruiser (the [dependency rules](../../project/PROJECT.md#commands)) refuses an `index.ts` imported from inside its own package, so a second barrel has no use, and a `./testing` export outside tests. Prettier orders the class names. lint refuses a direct import of server code from a `'use client'` file, and so does dependency-cruiser for the packages; neither is a guarantee about the bundle. Lint sees the usual spelling, not every one: `React.useMemo`, `window.onbeforeunload`, a renamed problem and a dynamic import pass it. The rest is judged in review, against the packages' source and not a green run.

## Anti-patterns (review triggers)

A page with `useEffect`, `fetch` and loading flags · `'use client'` on a layout without need · a query result copied into state or context · parallel booleans for one status · an effect in a screen · a hook outside `hooks/` · a second barrel · a hand-written retry, transport or "could not be read" beside the shared one · a `div` with `onClick` · a feature component in `design-system` · the same class string in two files · a hook or service whose only job is to hide a few guards · a write, or a read without a subscription, while rendering · props passed through more than three levels where `children` would do.

## References

[Next.js project structure](https://nextjs.org/docs/app/getting-started/project-structure) · [Error handling](https://nextjs.org/docs/app/getting-started/error-handling) · [Data security](https://nextjs.org/docs/app/guides/data-security) · [Choosing the state structure](https://react.dev/learn/choosing-the-state-structure) · [Preserving and resetting state](https://react.dev/learn/preserving-and-resetting-state) · [You might not need an effect](https://react.dev/learn/you-might-not-need-an-effect) · [Turborepo internal packages](https://turborepo.dev/docs/core-concepts/internal-packages) · [Testing Library priority](https://testing-library.com/docs/queries/about/#priority).
