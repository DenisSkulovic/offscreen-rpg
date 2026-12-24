# Server state and the frontend-backend contract

**Verdict.** The base is sound: one fetch client, zod-parsed answers, `queryOptions` factories, no automatic replay of paid commands, one 401 fence. The gaps are (a) strict answer schemas that break open tabs on a deploy, (b) three conventions repeated per call site instead of set once, (c) two ways to seed the cache, (d) refetch failures that hide good data, (e) an event stream that never reopens after a refusal.

"FACT" was read in the linked source, the installed 5.107.1 source or our code. "JUDGMENT" is mine. Nothing was run in a browser. One lint check was run (finding 5).

## 1. Findings, by value

### 1. Parse answers tolerantly in the browser; be strict on the server

**Convention:** answer schemas use `z.object`; `z.strictObject` is for what the server receives.

- FACT: `z.object` strips unknown keys, `strictObject` throws ([Zod](https://zod.dev/api)). RFC 9457 §3.2: clients "MUST ignore" problem extensions they do not recognize ([RFC](https://www.rfc-editor.org/rfc/rfc9457.txt)). Next names old clients meeting new servers "version skew" ([Next](https://nextjs.org/docs/app/guides/self-hosting#version-skew)).
- FACT (ours): `storyViewSchema`, `passagePageSchema`, `billingViewSchema`, `collectionPageSchema` and others are strict, and the browser parses with them. Any added field makes every open tab throw `malformed_response`. For a paid command with a parsed answer, that also reads as "outcome unknown". `web-http/wire.ts` already applies the tolerant rule to problems, and says why.
- FACT (ours): `AnswerOf<schema>` is compile-time only, and TypeScript allows extra properties on non-literal values, so the API can send a field the schema lacks. Only the catalogue controller parses its answer before sending.
- JUDGMENT: change both sides together. Make shared answer schemas `z.object`, and have the API pass answers through the same schema, so an unlisted field is removed before it leaves. Nest 12.0.3 ships `StandardSchemaSerializerInterceptor` + `@SerializeOptions({ schema })` for this (read in the installed package; its docs page would not load). `DescribeRoute` could set it, so no route repeats it. Loosening the browser alone would make a server leak silent. `docs/system/privacy-and-data-lifecycle.md` requires "a strict public schema", so this is a **requirements change**.
- Limits: a new enum or union member still breaks old tabs. Ship the reader first, or give that field a deliberate fallback. Keep strict: request bodies, model output, stored records.
- Current rule: misses it. Enforce: `no-restricted-syntax` on `strictObject` in response schema files (needs a file convention separating requests from answers), plus one test that adds an unknown key to each answer fixture.

### 2. Set client-wide policy once, on the QueryClient

**Convention:** defaults live in `defaultOptions`; a query states only its exception.

- FACT: per-call options override `defaultOptions` ([source, `defaultMutationOptions`](https://github.com/TanStack/query/blob/main/packages/query-core/src/queryClient.ts)). TanStack's SSR guide sets `staleTime` there ([guide](https://tanstack.com/query/latest/docs/framework/react/guides/advanced-ssr)).
- FACT (ours): `networkMode: 'always', retry: false` is written on every command mutation found. `retry: false` is already the scope's default. `staleTime: 30_000` plus the same one-retry function recur on most reads, and that function exists **three times** (stories, story-play, library).

```ts
defaultOptions: {
  queries: { staleTime: 30_000, retry: retryTransientOnce }, // exported by web-http
  mutations: { networkMode: 'always', retry: false, meta: { scope } },
}
```

- JUDGMENT: this is safer, since a new paid command cannot forget the offline setting. Admin's `ON_REQUEST_ONLY` stays as the explicit exception; the workbench and the start-state read keep theirs. AW-20 ("no read is retried unless the owning feature asks") must change for the query half.
- Trap: options merge shallowly, so a mutation with its own `meta` loses `scope`.
- Current rule: contradicts it ("sets `networkMode: 'always'` and `retry: false` **on that mutation**"). Enforce: one test on the scope's client; review for repeats.

### 3. Seed the cache one way: `HydrationBoundary`

**Convention:** the route's server loader fills a request-local `QueryClient` using the same options factory, returns `dehydrate(client)`, and the screen reads with plain `useQuery`.

- FACT: the App Router guide focuses on the hydration APIs, though `initialData` also works ([guide](https://tanstack.com/query/latest/docs/framework/react/guides/advanced-ssr)). `initialData` counts as "totally fresh, as if it were just fetched" unless `initialDataUpdatedAt` is given ([guide](https://tanstack.com/query/latest/docs/framework/react/guides/initial-query-data)). Hydration replaces an existing entry only when the incoming data is newer ([source](https://github.com/TanStack/query/blob/main/packages/query-core/src/hydration.ts)). Next reuses a page's payload on back/forward ([glossary](https://nextjs.org/docs/app/glossary#client-cache)).
- FACT (ours): Library hydrates. Home, My Stories and Story Play pass `initialData` without a timestamp.
- Consequence (derived, not reproduced): our client outlives navigation, so a newer server read is ignored when the key is already cached; and an old payload restored by Back counts as fresh for 30 s once the entry is gone.
- Limits: hydrating newer page 1 of an infinite list replaces pages the reader had loaded. Timestamps compare server and browser clocks. Story Play's refusal marker exists because of `initialData`; hydration may make it unnecessary, but prove that with its tests.
- `initialData` stays right for a value already in hand (Admin's first spending page).
- Current rule: vague ("passed as props **or** prefetched"). Enforce: review.
- Skip un-awaited prefetch with `useSuspenseQuery` streaming until a slow secondary region is measured.

### 4. Check `data` before `error`

**Convention:** render data if there is any, and show a refetch failure beside it.

- FACT: after a failed background refetch a query has `status: 'error'` **and** the old `data`; the maintainer checks data first for this reason ([TkDodo](https://tkdodo.eu/blog/status-checks-in-react-query)).
- FACT (ours): Library's `open-document`, `version-history` and `document-list`, Admin's lists, and the workbench `files-panel` test `isError` first. `passage-content` checks data first. Most of those reads never refetch by themselves, so today this is mainly harmonization.

```tsx
if (q.data)
  return (
    <>
      <List items={q.data} />
      {q.isError && <RefreshFailed onRetry={q.refetch} />}
    </>
  );
if (q.isError) return <ReadFailure onRetry={q.refetch} />;
return <Loading />;
```

- Exception: when stale content must not stay visible (access withdrawn; Admin figures about to be edited), refuse first, on purpose.
- Current rule: its "four explicit states" list omits this fifth state, _populated, refresh failed_. Enforce: a test per screen, success then failing refetch.

### 5. One key shape, reused from the factory

**Convention:** `[feature, ownerTag, kind, ...ids]`; elsewhere use `xOptions(...).queryKey`, never a retyped array.

- FACT: generic to specific is the maintainer's structure ([TkDodo](https://tkdodo.eu/blog/effective-react-query-keys)). `prefer-query-options` requires keys to be reused from `queryOptions` ([rule](https://tanstack.com/query/latest/docs/eslint/prefer-query-options)); we enable it through `recommended-strict`.
- FACT (ours): the shapes are `['stories', owner, …]`, `['archive', owner, …]`, `['admin', owner, …]`, but `[owner, 'story', …]`, `[owner, 'dev', …]` and `['dev-capabilities', owner]`.
- FACT: **the rule file's own `queries.ts` example fails our lint.** I ran it: `exhaustive-deps: missing in your queryKey: ownerTag`.
- JUDGMENT: a small `storyKeys` object is justified only for a _prefix_ several queries share. No key-factory library.

### 6. Share options, not hooks

**Convention:** `queries.ts` exports `queryOptions` factories with no pass-through options; components call `useQuery({ ...storyOptions(id), select })`. Write a hook only when it adds behavior.

- FACT: "The best abstractions are not configurable"; custom hooks should sit on top of `queryOptions` ([TkDodo, Feb 2026](https://tkdodo.eu/blog/creating-query-abstractions)). `mutationOptions` is the equivalent, useful when options are shared with `useIsMutating` or `useMutationState` ([docs](https://tanstack.com/query/latest/docs/framework/react/typescript#typing-mutation-options)).
- JUDGMENT: keep `use-<command>.ts` for mutations. Do not introduce `mutationOptions` until something shares them.
- Current rule: mostly covers it. Say explicitly "no `useStory()` that only wraps `useQuery`".

### 7. Put cache work in the mutation, UI work at the call

**Convention:** invalidation goes in `useMutation` callbacks and is **returned**; navigation, focus and toasts go in `mutate(vars, { onSuccess })`.

- FACT: callbacks on `mutate` do not run if the component has unmounted; those on `useMutation` do ([docs](https://tanstack.com/query/latest/docs/framework/react/guides/mutations)). A returned promise keeps the mutation pending until the refetch ends ([docs](https://tanstack.com/query/latest/docs/framework/react/guides/optimistic-updates)).
- For unknown outcomes use `onSettled`: a lost answer may have committed. Use `setQueryData` only when the answer _is_ the complete resource, otherwise invalidate.
- FACT (ours): `useRetryOpening` and `Illustration` invalidate in a `finally` inside `mutationFn`; `useChangeSave` uses callbacks. `useStart`'s module-level screen counter is a justified exception: STW-49 also covers someone who left and came back, which `mutate` callbacks cannot.
- Invalidate-everything through `MutationCache` is a legitimate maintainer pattern ([TkDodo](https://tkdodo.eu/blog/automatic-query-invalidation-after-mutations)) but wrong here: Admin reads are audited.
- Optimistic UI: prefer rendering `mutation.variables` while pending ("the simpler variant"). Touch the cache only when several places must show it. The rule's ban for money and paid generation is right.

### 8. Type the shared `meta` once

**Convention:** augment `Register` beside the client.

- FACT: supported for `mutationMeta`, `queryMeta`, `defaultError` and keys ([docs](https://tanstack.com/query/latest/docs/framework/react/typescript#registering-global-meta)).
- FACT (ours): five source files repeat `meta?.scope instanceof AbortSignal`, one through a helper with its own spec.

```ts
declare module '@tanstack/react-query' {
  interface Register {
    mutationMeta: { scope?: AbortSignal };
  }
}
```

- JUDGMENT: do this, delete the helper. Leave `defaultError` as `Error` and narrow with `instanceof ApiError`: a query can also throw a programming error. Not compiled here.

### 9. Event streams carry hints; the page reopens a closed stream itself

**Convention:** on a hint, invalidate; on open, invalidate once; on a _failed_ stream, reopen with capped, jittered delay while visible and online; poll as the safety net.

- FACT: the maintainer prefers invalidation over merging pushed data ([TkDodo](https://tkdodo.eu/blog/using-web-sockets-with-react-query)). We do this.
- FACT: the browser reconnects after a dropped connection, but a non-200 answer or wrong content type **fails the connection permanently** ([WHATWG](https://html.spec.whatwg.org/multipage/server-sent-events.html)).
- FACT (ours): `use-story-events.ts` never reads `source.readyState`. One 502, 503 or 429 while reconnecting (say, during an API restart) leaves the screen "unavailable" until remount. Polling still covers work in progress; a _settled_ story no longer hears of changes made elsewhere until refocus. In the workbench, `DevStream` has the same gap.
- FACT: WHATWG suggests a comment line about every 15 s against proxy timeouts; I found a heartbeat only in the dev stream. Over HTTP/1.1 the browser allows 6 connections per domain across all tabs ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)), so six story tabs could block the API. I did not verify that our gateway serves HTTP/2.
- `streamedQuery` is still exported as experimental and rebuilds an answer from chunks; it does not fit hint streams. Current rule: silent on SSE. Enforce: a hook test with a fake `EventSource` closed on error.

### 10. Contract types: keep the shared schemas, do not generate a client

**Convention for our case:** one zod schema per answer, exported by the domain package's `./schemas`, used by the API to type, describe and (finding 1) serialize, and by the browser to parse.

| Option                                                                                                                                                 | Fits when                     | Here                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------- | ----------------------------------------------------- |
| Shared schema package                                                                                                                                  | one TypeScript monorepo       | **keep**: types and runtime check from one source     |
| [openapi-typescript](https://github.com/openapi-ts/openapi-typescript)                                                                                 | other repo or language        | "runtime-free types": no check of the answer          |
| hey-api, Orval                                                                                                                                         | many endpoints, external spec | generated code duplicating schemas we own             |
| [tRPC](https://trpc.io/docs/client/tanstack-react-query/usage), [oRPC](https://orpc.dev/docs/openapi/integrations/implement-contract-in-nest), ts-rest | greenfield                    | replaces the transport or controllers for little gain |

- JUDGMENT: across the industry, generation from OpenAPI is the common choice when client and server do not share code. They do here. The rule's "no API client generator framework" stands; add the reason.
- Remaining drift: **path, method and status** are typed by hand in `queries.ts`. Simplest guard: one contract test that takes the requests MSW sees in package tests and requires each method + path + success status to exist in `apps/api/openapi.json`.

### 11. Map error codes from the closed list, checked by the compiler

**Convention:** UI switches on `code` (never `title`/`detail`), through a table typed by the owning package's code union, with one general fallback.

- FACT: consumers "SHOULD NOT parse the `detail` member" ([RFC 9457 §3.1.4](https://www.rfc-editor.org/rfc/rfc9457.txt)).
- FACT (ours): `STORY_PLAY_REFUSALS` is exported, yet the web tables are `Record<string, …>`, so a typo or a renamed code compiles. `PRE_ADMISSION_STATUS` is copied in two packages and restates the API's code-to-status table; "refused before admission" is a server guarantee.
- Fix: `satisfies Partial<Record<RefusalCode, NoticeCode>>`; Story Play exports the pre-admission set once. Enforce: the compiler.

### 12. Show a request reference on unexpected errors

- FACT (ours): the API sends `X-Request-Id` and `requestId` in every problem; `problemSchema` drops it (WH-26), so neither the user nor our browser reports can cite it.
- JUDGMENT: keep `requestId` on `ApiError`; show "Reference: …" only for 5xx and unreadable answers. Reading the header also covers bodies that fail to parse. Do **not** add browser tracing or `traceparent`: we deliberately strip it, and the id joins to the server trace.

### 13. Commands: what is already right, and the names for it

- Idempotency: starts and Admin changes carry a client id; story choices are identified by content. This matches the direction of the IETF `Idempotency-Key` draft (still a draft, [-09](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/)): same key only with the same payload. Keep ours; no header needed.
- Stale versions: Admin's revision in the body with a 409 does the job of `ETag`/`If-Match`. Write one convention: _send the version you read; on conflict keep the user's input, reread, explain, let them resubmit_. No HTTP ETags beside it.
- 401: one `QueryCache`/`MutationCache` `onError` fence is the conventional place. Gap: calls made outside Query bypass it, so require every authenticated call to go through Query.
- Timeouts: `AbortSignal.any([caller, AbortSignal.timeout(ms)])` is the native form, and we use it.
- Regular Zod in the browser is fine: its docs advise it unless bundle limits are "uncommonly strict" (about 4 to 9 kB gzip in their examples) ([Zod Mini](https://zod.dev/packages/mini)).

### 14. Small conventions worth one line each

- `skipToken` instead of `enabled` plus placeholder arguments. Library passes `{ documentId: '', versionId: '' }` only to satisfy types. `refetch()` does not work with it ([docs](https://tanstack.com/query/latest/docs/framework/react/guides/disabling-queries)).
- `isPending` means "no data", even when disabled or offline; a query that may be disabled shows its spinner on `isLoading`.
- `placeholderData: keepPreviousData` for page or filter changes, dimmed with `isPlaceholderData`; never across users or stories.
- Infinite lists refetch **every loaded page in sequence** ([docs](https://tanstack.com/query/latest/docs/framework/react/guides/infinite-queries)). `maxPages` also needs `getPreviousPageParam`; consider it only for lists that grow long.
- `refetchInterval` returns a number or `false`. Our two `WeakMap` backoffs are correct-looking but heavy; a delay derived from `Date.now() - dataUpdatedAt` may replace them.
- `fetchQuery`, `prefetchQuery` and `ensureQueryData` are **deprecated** in 5.107 for `client.query` / `client.infiniteQuery`. We already use the new names, and `@typescript-eslint/no-deprecated` guards it; most online examples are outdated.
- `useSuspenseQuery`: not as a second default. It throws only when there is no data, cannot be disabled, and runs a component's queries in series ([docs](https://tanstack.com/query/latest/docs/framework/react/guides/suspense)). `throwOnError` belongs only where a route's `error.tsx` is truly the wanted view.
- Mutation `scope: { id }` serializes commands by **queueing** them; wrong for paid commands, where a second click must be refused.
- No persister: private text would be written to browser storage.
- Tests: new `QueryClient` per test, MSW for HTTP. A `retry` set in the options factory overrides a test client's `retry: false` ([docs](https://tanstack.com/query/latest/docs/framework/react/guides/testing)); finding 2 removes that trap.
- Devtools: not installed. Add `@tanstack/react-query-devtools` as a dev dependency; it is bundled only in development.

## 2. The current rule: wrong, outdated or vague

1. The `queries.ts` example omits `ownerTag` from the key and fails our own lint (verified).
2. "Enforcement notes" says Query rules apply to `apps/web` and `packages/web/authn` only. The config applies them to all of `apps/web` and `packages/web/*`, except Node-side files.
3. "`networkMode` and `retry` on that mutation" should become a client default (finding 2).
4. The Query bullet is one paragraph with about fifteen rules. Split it: keys, freshness, commands, session scope, streams.
5. "Passed as props or prefetched" leaves two patterns; choose one (finding 3).
6. "Optimistic updates only with rollback" ignores the simpler `variables` form.
7. "One `queryOptions` factory per feature" should read "per read".

## 3. Topics nobody asked about

- **Version skew.** `next.config.ts` sets no `deploymentId`. Next uses it to turn a mismatched navigation into a full reload ([docs](https://nextjs.org/docs/app/guides/self-hosting#version-skew)). Relevant for rolling releases; also the partner of finding 1. The reload loses unsaved component state.
- **API change order.** Add fields freely; remove in two releases (readers stop, then the server); add enum values reader-first. No rule says this.
- **`Retry-After`.** The API sends it on 429, `content_busy` and `retry_later`; the client drops it, and retry ignores it. Honor it for safe reads or stop sending it.
- **Ownership of server-rendered data.** Do not render the same fact in a Server Component _and_ from Query: the server copy goes out of date on refetch ([docs](https://tanstack.com/query/latest/docs/framework/react/guides/advanced-ssr#data-ownership-and-revalidation)).

## Suggested order

Rule text first (section 2, findings 4 to 7, 14). Then the small code wins: 2, 8, 11, 12. Then the behavior fixes, each with its requirement and failing test: 1, 9, 3.
