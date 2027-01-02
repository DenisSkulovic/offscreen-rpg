# Web data | reading, commands, streams and the API contract

**Owns:** how browser code and server components read from the API, send commands, follow live changes, keep one person's data from another, and understand answers and refusals. **Does not own:** client state and hooks ([stack web](stack-web.md#state-and-data)), how the API is built ([server](../nest/stack-server.md)), or what sessions guarantee ([identity requirements](../../project/PROJECT.md#stacks)).

The browser and the API share one repository, so they share one definition of each answer: a Zod schema exported by the owning package's `./schemas`. The API types and describes its answer with it, the browser parses with it. No generated client, no tRPC: they solve the case where the two sides cannot share code.

## Transport

- **(B)** Every request goes through `web-http`, which owns fetch, the owner header, the deadline, cancellation, decoding and typed errors. Server components use `web-http/server`, where cookies and the internal address travel. One read stands outside it: the session read in `apps/web/src/server/session.ts`, which learns the owner tag the transport must send. The transport knows no React, no Query and no feature.
- **(B)** Every authenticated browser request runs inside a query or a mutation. The one handler of a lost session sits on the query client and sees nothing else; whoever else needs to tell a lost session asks `isOwnerRefusal` of `web-http` and never copies its rule. The exception is an `EventSource`, whose hints only trigger reads.
- **(B)** An answer counts only when both its status and its schema match. A failed response to a command does not prove that the command had no effect.

## Policy lives on the client

- **(B)** Freshness, retry and network behavior are set once, in the `QueryClient` defaults of the session scope: a read is fresh for 30 seconds and is retried once after a transient failure; a command runs once, now, or fails (`networkMode: 'always'`, `retry: false`). Transient is what `retryTransientOnce` of `web-http` accepts, never a 4xx or a malformed answer. `retry: false` alone would let Query hold a command while offline and send it later.
- **(B)** A query or mutation states only its exception to the defaults, with the reason beside it. Repeating a default is a defect. A mutation with its own `meta` keeps `scope`: options are not merged deeply.
- **(D)** The shape of `meta` is declared once, through TanStack Query's `Register` interface. No call site checks its type again.

## Reading

- **(B)** `queries.ts` has one `queryOptions` factory for each read. A component calls `useQuery(noteOptions(...))`, adding at most `select` or `enabled`. No hook that only wraps `useQuery`.
- **(B)** A key is `[feature, ownerTag, kind, ...ids]`, general to specific. Elsewhere take it from the factory (`noteOptions(ownerTag, id).queryKey`); never type the array again. A named constant is justified only for a prefix that several reads share.

```ts
export const noteOptions = (ownerTag: string, noteId: string) =>
  queryOptions({
    queryKey: ['notes', ownerTag, 'detail', noteId],
    queryFn: ({ signal }) =>
      requestJson({
        path: `/api/notes/${noteId}`,
        ownerTag,
        signal,
        schema: noteSchema,
        problemSchema,
      }),
  });
```

- **(B)** Look at `data` before `error`. After a failed refresh a query holds both, and good content must stay on the screen:

```tsx
if (note.data) {
  return (
    <>
      {note.isError && (
        <ReadFailure
          title="The note could not be refreshed."
          onRetry={note.refetch}
          retrying={note.isFetching}
        />
      )}
      <Note note={note.data} />
    </>
  );
}
return (
  <FirstRead
    failed={note.isError}
    title="The note could not be loaded."
    onRetry={note.refetch}
    retrying={note.isFetching}
  >
    <Loading label="Loading the note">
      <Skeleton className="h-40" />
    </Loading>
  </FirstRead>
);
```

`onRetry` is typed `() => Promise<unknown>`, and the shared part handles the promise. `FirstRead` keeps "Try again" and its focus: a first read that is tried again is `pending` once more, so a branch on `isError` would take the pressed button away. Give it a `key` where another subject takes its place without a new screen. Refuse first, on purpose, when old content must not stay visible: access was withdrawn, or figures are about to be edited.

- **(B)** A route seeds the cache one way: its server loader fills a request-local `QueryClient` through the same options factory and returns `dehydrate(client)`, the page renders `HydrationBoundary`, and the screen uses plain `useQuery`. The boundary sits inside `PageIdentity`, never around it: outside, it would write into the cache of the previous session. `initialData` has no age, so an old payload would count as fresh; use it only for a value already in the browser. A fact is not rendered both by a Server Component and from Query. A read that is audited, or whose result is not kept after the screen closes, is not seeded: the screen reads it.
- **(D)** A read that has no argument yet uses `skipToken`, not placeholder arguments. `isPending` also means "disabled": a read that may be disabled shows its spinner on `isLoading`.
- **(D)** Changing the page, sort or filter of one list keeps the old rows, dimmed (`placeholderData: keepPreviousData`). Choosing another subject (person, note, document) shows loading. When a page that failed is tried again, Query offers the old rows once more, which would take `FirstRead` and its pressed button away: show data only when it is not `isPlaceholderData && errorUpdateCount > 0`.
- **(B)** A read says something the screen shows. No request goes out only to learn whether to offer a link or a control: the answer that the screen already reads says so, as a field or a listed command. When it does not, change that answer first. Nor is a large answer read for one number in it.
- **(B)** A refusal that will not change, such as a feature this deployment does not have, is an answer and is stored as data. Left as an error, it is asked again at every mount and every return to the tab.
- **(B)** An infinite query reads **all** its loaded pages again at each refetch, one after the other, and a failure in the middle starts over ([how they work](https://tkdodo.eu/blog/how-infinite-queries-work)). So each one names its case beside its options: its pages cannot change (`staleTime: 'static'`); or it is short, or keeps at most `maxPages`; or only its newest page changes, and then that page is a query of its own and the older ones are static. Where a requirement wants every loaded page current, the interval grows while nothing changes. Any other repeated read of a list without a bound is a defect.
- **(D)** Order reads with Query's cancellation, not with counters. A `queryFn` that writes to the cache calls `signal.throwIfAborted()` before each write.

## Commands

- **(B)** A command under a session is a `useMutation` in `hooks/use-<command>.ts`; a page without a session keeps one status and the same press guard in its hook. Cache work goes in the mutation's own callbacks and is returned, so the control stays pending until the screen is current. Focus, and navigation that serves only the person still on this screen, go in the callbacks of `mutate`, which do not run after the component is gone; navigation the outcome itself requires, such as after sign-out, goes in the mutation's own `onSuccess`.
- **(B)** Three outcomes, not two: done, refused, unknown. After an unknown outcome, read the state again and say so; never send again by yourself and never call it a failure. Invalidate on settling, since a lost answer may have been a success.
- **(B)** A paid or irreversible command carries its identity (a client key, or the content it acts on) and is guarded against a second press before React has rendered. Disabling the button is feedback, not the guard. Do not serialize such commands with a mutation `scope`: that queues the second press instead of refusing it.
- **(B)** A stored record of an unresolved paid command is parsed with a schema. Unreadable is not absent: keep it, send nothing, say so.
- **(B)** A change of something others can change sends the version that was read. On a conflict, keep what the person typed, read again, explain, and let them submit.
- **(D)** Write to the cache only when the answer is the complete resource; otherwise invalidate. Optimistic display is for reversible actions only, normally by drawing `mutation.variables` while pending. Never for money, permissions or paid generation.

## Refusals and errors

- **(B)** The interface decides by `code`, never by `title` or `detail`. The table from code to wording is typed by the code union the owning package exports, so a renamed code does not compile, and it has one general fallback.
- **(D)** Which codes mean "refused before anything started" is a fact of the server package, exported once by it.
- **(D)** An unexpected failure shows the request reference the API sent, so a person can quote it. An expected refusal does not.

## Live changes

- **(B)** A stream carries hints: on a hint, and once on each opening, invalidate. The data itself comes from the read.
- **(B)** The browser reconnects after a dropped connection but gives up for good after any answer other than a valid stream. The hook reopens it itself, with a growing, randomized delay, while the page is visible and online. `EventSource` does not reveal the status, so it reads the resource first; if that read is refused or the session is gone, it stops for good. Polling is the safety net, not the mechanism.
- **(B)** Every hint is followed by a read that began after it. `invalidateQueries` gives that once the query has data, because it cancels the read under way. It does not for a first read, which it joins: follow that one by one more. `cancelRefetch: false` alone loses the hint.
- **(D)** One stream per screen, closed on unmount.

## Which cache answers

Five caches can hold the same fact. Each has one job here; a second cache for the same job needs a reason.

| Cache                    | Here it holds                                               | Becomes current by                                             |
| ------------------------ | ----------------------------------------------------------- | -------------------------------------------------------------- |
| TanStack Query           | every private answer, for one session                       | its age, an invalidation, a hint                               |
| React's `cache()`        | one server request's session read                           | ending with the request                                        |
| Next's client cache      | layouts and loading pages; a dynamic page is not kept       | navigation                                                     |
| The browser's HTTP cache | hashed scripts and styles for good; private JSON never      | a new file name; for a private picture, asking with its `ETag` |
| Redis                    | what the server side needs ([caching](../redis/caching.md)) | its own rules                                                  |

- **(D)** A conditional request (`ETag`, `304`) saves the bytes, not the session check, the permission check or the database read. Use it for large bytes that rarely change; for JSON that is read often, first make the answer smaller, compress it, or read it less often.

## One person's data

- **(B)** On the server a `QueryClient` lives for one request. In the browser one lives for one confirmed session, identified by the owner tag and not only by the user: signing in again as the same person is a new scope. The tag is an opaque marker; no credential appears in a key, an address or a log.
- **(B)** Leaving a scope cancels its reads, clears its cache and the drafts it holds in memory, and stops its commands: a mutation that chains steps stops when `meta.scope` is aborted. A result that arrives after its scope ended is dropped, and every command carries the owner tag, so the API refuses it under another session. Nothing private is persisted by the cache. What a tab may keep of a person's own typed text is said in [what a browser keeps](../../project/PROJECT.md#stacks).
- **(B)** Tests cover signing in again as the same person, an old tab, answers in reversed order, a change of scope, and a refused stale command.

## Changing a contract

Tabs stay open across a release, so an old browser meets a new API.

- **(B)** The browser learns a new enum or union value one release before the API sends it. A field is removed in three steps: the schema makes it optional and readers stop using it; a release later the API stops sending it; only then does it leave the schema. Answer schemas refuse unknown fields, so a new field also reaches the browser first.
- **(D)** Path, method and success status must exist in `apps/api/openapi.json`.

## References

[Query options](https://tanstack.com/query/latest/docs/framework/react/guides/query-options) · [Advanced server rendering](https://tanstack.com/query/latest/docs/framework/react/guides/advanced-ssr) · [Mutations](https://tanstack.com/query/latest/docs/framework/react/guides/mutations) · [Typing global meta](https://tanstack.com/query/latest/docs/framework/react/typescript#registering-global-meta) · [Checking data first](https://tkdodo.eu/blog/status-checks-in-react-query) · [Query keys and invalidation](https://tkdodo.eu/blog/effective-react-query-keys) · [Infinite queries](https://tanstack.com/query/latest/docs/framework/react/guides/infinite-queries) · [Query abstractions](https://tkdodo.eu/blog/creating-query-abstractions) · [Server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html) · [Problem details, RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.txt).
