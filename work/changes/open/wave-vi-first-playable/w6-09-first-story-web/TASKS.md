# W6-09 | Task queue

- **Base:** latest main, including accepted ownerTag source. Actual W6-08 DTO outputs release relevant screen source before its full join; joined API and executable predecessors required for final activation/qualification. Record consumed SHA at dispatch.
- **State:** commissioned under the Wave VI group; releases are in the [group register](../README.md#construction-state-and-dispatch-2026-12-07). T01 done at unit scope; `next build` and browser behaviour NOT RUN. T02 source is committed (16 tests in a composition with the unjoined W6-08 source); this branch does not typecheck until W6-08 joins. T05 source is committed too (21 tests in the same kind of composition). T06 is committed and wired into `NowScreen` (35 package tests). **Selected task:** none; T03 is next, partly held on the browser launch selection.
- **Contract owners:** [FSX](../../../../designs/open/first-story-experience/E2-CANDIDATE.md) and [CHANGE](CHANGE.md).
- **Shared locks:** `apps/web/next.config.ts`, `pnpm-workspace.yaml` and the lockfile (custodian).
- **DAG (source):** T01 → (T02 ∥ T05); T02 → T03 → T04; T05 → T06; all → T07. T02/T05 consume the corresponding W6-08 T03 owning DTO source; T03 consumes selection DTOs; T06 consumes the player phase/event contract. Use MSW and Testing Library against canonical schemas, not a running Temporal stack. Real route integration and final join retain joined predecessors.
- **Every package:**
  - It follows [stack web, web package shape](../../../../../.agents/rules/stack-web.md#web-package-shape): JIT exports, `screens/`, `components/` and `queries.ts`, with React, Next and React DOM as peers.
  - Server loaders sit in `./server` with `import 'server-only'`.
  - Pages receive `ownerTag` as a prop from the app route. Each capability package sets `X-Offscreen-Owner` in its **own** `queries.ts` fetchers and uses the standard `useQueryClient()`; it never imports another capability `-web` package or `OwnerScope`. It parses every response with the owning package's `./schemas`.
  - Tests use Vitest, Testing Library, `user-event` and MSW.

## T01 | Owner scope, session and sign-in return | DONE

- **Release:** from the owner-tag implementation now present on the refreshed target; no W6-08 whole-Change wait.
- **Depth:** PATCH.
- **May write:**
  - `apps/web/src/server/session.ts` and its test;
  - `apps/web/app/(authenticated)/layout.tsx`;
  - `packages/web/authn/src/{components/sign-in-button.tsx,owner-scope.tsx,index.ts}` and their tests;
  - `packages/web/authn/package.json` (adds `@tanstack/react-query`; custodian).
- **Read:**
  - [FSX §6](../../../../designs/open/first-story-experience/E2-CANDIDATE.md#6-session-incarnation-h3-g06-cf-8) "Web";
  - `session.ts:26–60`;
  - `sign-in-button.tsx:69`.
- **Algorithm:**
  - `requireUser` returns `{…user, ownerTag}` from `/me`, still request-cached.
  - `OwnerScope({ownerTag, children})` is a client component in `@offscreen/authn-web`, mounted **only** by `apps/web/app/(authenticated)/layout.tsx` under `key={ownerTag}`. It owns the one `QueryClient` and provides it with `QueryClientProvider`.
    - It handles 401 and 409 `web_owner_changed` centrally in the `QueryCache` and `MutationCache` `onError`, by matching the Problem Details `status` and `code`: it cancels queries, clears the cache, records the refusal watermark and routes to a re-bootstrap.
    - It never replays the click. It exports no fetch helper; capability packages do not import it.
  - Sign-in `callbackURL` = `/home`. A `returnTo` value passes only if it matches the allowlist `^/(home|stories(/new|/launches/<uuid>|/<uuid>(/history(/\d+)?)?)?)$`. Otherwise it is dropped.
  - **Placement:** `OwnerScope` lives in `@offscreen/authn-web` and is imported only by the app layout, so no capability package imports another ([architecture boundaries](../../../../../.agents/rules/architecture-boundaries.md#the-web-family--browser-side-packages-owner-decision-2026-12-03)).
- **Test:**
  - A tag change remounts the scope and the old cache is gone.
  - A 409 `web_owner_changed` from any query or mutation reaches the central handler once.
  - The allowlist refuses `//evil`, `/\evil`, `%2F%2Fevil` and `javascript:`.
- **Stop:** `/me` lacks `ownerTag`.
- **For T02 and T05:** a capability fetcher throws a value with a numeric `status` (from the HTTP response) and the string `code`; the client default is `retry: false`, and a safe GET that opts into one transient retry excludes 4xx. Nothing produces `returnTo` yet; `/home` resolves after T02 and T07.

## T02 | Home and My Stories | PLANNER-READY

- **Release:** T01 plus actual canonical Home/list DTO source from W6-08 T03. Author and prove via MSW before server assembly; no duplicate DTO.
- **Depth:** PATCH.
- **Requires:** T01.
- **May write:** `packages/web/stories/src/{screens/{home,my-stories}-screen.tsx,components/**,queries.ts,server/**}`, `test/**`.
- **Read:** [FSX §2](../../../../designs/open/first-story-experience/E2-CANDIDATE.md#2-journey-and-screens) rows `/home` and `/stories`.
- **Algorithm:**
  - Server loaders call `GET /api/stories/home` and `/api/stories?cursor=` with the forwarded cookie and the tag, `no-store`, with a 10 s timeout. Client fetchers in `queries.ts` set the header from the `ownerTag` prop.
  - Home renders `continue`, `my-stories` or `begin`, plus the projected launch rows.
  - My Stories pages with Query `useInfiniteQuery`, a key that includes the tag, `staleTime` 30 s, and at most one transient retry on a safe GET.
  - Verified empty, no matches and unavailable are three distinct states. A skeleton is never shown as empty.
- **Test:**
  - Each Home projection.
  - An error is not shown as empty.
  - Paging.
- **Stop:** none.

- **Done:** `@offscreen/stories-web` (`HomeScreen`, `MyStoriesScreen`, `StoriesSkeleton`; `./server` loaders take `{apiOrigin, cookie, ownerTag}`). `msw` 2.11.3 is pinned directly; it has no catalog entry. "No matches" cannot occur until search exists (confirm). T03 or T04 owns reading the local recovery pointer on Home.
- **For T07:** add the package to `transpilePackages` and the web dependencies; add `@source "../../../packages/web/stories/src"` to `apps/web/app/globals.css` (not in T07's write list); extend the React, Query and browser-import lint rules to the package, excluding `src/server/**` from the browser-import block.

## T03 | New story form | PLANNER-READY

- **Release:** T02 and owning selection/quote DTO source; only reference-picker integration waits for W6-10b T03, and only developer controls need W6-10 capabilities.
- **Depth:** high: quote freshness and the frozen tuple.
- **Requires:** T02.
- **May write:** `packages/web/stories/src/{screens/new-story-screen.tsx,components/{premise-field,template-select,profile-select,customize-panel,reference-picker,prepared-list,quote-panel}.tsx,use-launch.ts}`, `test/**`.
- **Read:**
  - [FSX §2 `/stories/new`, §2.1, §4 "Selection", §5](../../../../designs/open/first-story-experience/E2-CANDIDATE.md#21-creation-form);
  - [PLIB §2.1](../../../../designs/open/product-library/E2-CANDIDATE.md#21-creation-the-exact-reference-picker-composed-by-fsx);
  - [shared contracts §5](../../../../designs/committee/first-playable/CONVERGENCE.md#5-creative-settings).
- **Algorithm:**
  - The premise counter uses `.length`, limit 24,000, and typing is never blocked.
  - A template copies its text into the textarea. The profile preselects the server default.
  - Customize shows the effective settings from `/creative-settings/options` plus the profile `creativeDefaults`. Reserved controls are not shown as working controls.
  - **Hold after initialization** and **Inspect** render only when `GET /api/dev/capabilities` (W6-10) answers `{hold, inspect}` with that capability true; a 404 means no capabilities and the controls are absent.
  - The picker opens on request. It lists from `/api/collections?usableAsStoryReference=true` (W6-10b T03) and holds up to 4 exact `{collectionId, edition}` pins. A failed list never blocks a zero-reference launch.
  - Prepared experiences send only the customization the server supports.
  - **Quote:** any edit invalidates it. A new quote request is keyed by the exact current selection, and stale responses are ignored.
  - **Begin, with a synchronous in-flight ref:**
    1. Persist the pointer `{kind:'launch', operationId: launchId, initiatingUserId, createdAt, localDraftRef}` together with the frozen selection, consent and quote token in scoped `sessionStorage`. This happens **before** `fetch`. If storage is unavailable, fail closed with an explanation.
    2. `PUT /api/stories/launches/:launchId`.
    3. On 202, route to the launch status page.
    4. On a lost response, timeout or malformed success, perform exactly one status GET, then show **Check status**.
- **Test:**
  - A 24,000-unit premise with a non-BMP character counts correctly.
  - An edit after quoting clears the consent.
  - A double click sends one PUT.
  - Storage is written before fetch.
  - A dropped response leads to one GET and no second PUT.
  - The default-profile-unavailable message is shown.
  - A failed reference list still allows Begin with zero references.
- **Stop:** the W6-10b collections route is absent at dispatch. The picker then ships disabled with its "unavailable" state and the gap is recorded. The rest of the form is unaffected.

## T04 | Launch status and recovery | PLANNER-READY

- **Depth:** high.
- **Requires:** T03.
- **May write:** `packages/web/stories/src/{screens/launch-status-screen.tsx,components/launch-*.tsx,use-launch-status.ts}`, `test/**`.
- **Read:**
  - [FSX §2](../../../../designs/open/first-story-experience/E2-CANDIDATE.md#2-journey-and-screens) row `/stories/launches/[launchId]`;
  - [FSX §5.1](../../../../designs/open/first-story-experience/E2-CANDIDATE.md#51-lost-acknowledgement-protocol).
- **Algorithm:**
  - **Status read:** `GET /api/stories/launches/:launchId`, sending `X-Offscreen-Quote` when the pointer holds the token.
  - **`launch_unknown`:** show **Check status** and `certainAfter`. Begin stays disabled.
  - **`launch_not_admitted`:** clear the pointer and offer a fresh launch.
  - **The pointer clears only on** a receipt, an owner-guaranteed pre-admission refusal, or `launch_not_admitted`. A new submission never overwrites it.
  - **Phases:** each phase renders its label. **Open first scene** appears only from `actions.openFirstScene`, and **Review opening cost** from `actions.reviewOpeningCost`.
  - **Live updates:** progress uses T06's hook.
- **Test:**
  - Both 404 codes.
  - A reload before and after `certainAfter`.
  - A held launch never auto-starts.
  - An action is rendered only when the server offers it.
- **Stop:** none.

- **T03 and T04 built (unit scope):** `NewStoryScreen {userId, ownerTag}`, `LaunchStatusScreen {launchId, userId, ownerTag}`; the launch selection and catalogue schemas are browser-safe (`./schemas` in Stories and Storyteller). One launch pointer per user per tab; Begin disabled while it exists.
- **Remaining against FSX:** Customize offers only the invention preset (no override editing or profile defaults); no remaining-allowance display (the quote does not carry it); the unsent premise is not kept across reload; only the first storyteller page; no reload button on a stale selection; one failed poll stops polling. The launch PUT now rejects a bad selection in the pipe with 422; map its problem code to a pre-admission code.

## T05 | Now and Journal | PLANNER-READY

- **Release:** T01 plus canonical StoryView/publication/command DTO source; independent of T02/T03/T04 and backend native execution. Use MSW for network states; final command/route qualification uses real API.
- **Depth:** high: snapshot ordering and refusal watermark.
- **Requires:** T01.
- **May write:** `packages/web/story-play/**` (`@offscreen/story-play-web`): `screens/{now,journal,publication}-screen.tsx`, `components/{passage,choice-list,opening-cost-review,retry-panel}.tsx`, `queries.ts` (sets `X-Offscreen-Owner` from the `ownerTag` prop), `use-command.ts`, `server/**`, `test/**`.
- **Read:**
  - [FSX §2 rows Now and Journal, §2.2, §4 "Consent at a choice", §5, §5.2](../../../../designs/open/first-story-experience/E2-CANDIDATE.md#22-reader-and-accessibility).
- **Algorithm:**
  - **Passage:** paragraphs render as escaped text.
  - **Choices:** each offered intention appears once, with its cap. A click is the consent: it gets a fresh quote for `{purpose:'continuation'}`, mints `crypto.randomUUID()`, persists the command pointer before fetch, then sends `PUT /decisions/:operationId`.
  - **Opening and retry:** opening-start and retry follow the same pattern and appear only when `actions` offers them.
  - **Snapshots:** ordering is by request issue order, not by `version`. Each story-view fetch takes a monotonic request sequence; a response is applied only if its sequence is greater than the last applied one, together with Query's `cancelRefetch` and the refusal watermark. `version` is an opaque equality token: equal versions suppress re-render and focus moves only.
  - **Refusals:** a 404 records the refusal watermark and clears the prose.
  - **Journal:** newest-first pages with **Load older**. Historical options are inert.
  - **Announcements and focus:** a once-only **Read new passage** moves focus to the heading. The live region announces only meaningful transitions.
- **Test:**
  - Two choices at the same boundary: the loser keeps the old passage readable.
  - A stale choice refreshes the snapshot and never executes.
  - A late pre-watermark response is dropped.
  - A slower earlier request resolving after a later one is not applied.
  - An equal `version` causes no re-render and no focus move.
  - Focus does not move on polling.
- **Stop:** none.

- **Done:** `@offscreen/story-play-web` (`NowScreen {storyId, userId, ownerTag, initial?}`, `JournalScreen`, `PublicationScreen`, `loadStoryView`). Each choice shows a preview quote; the click takes a fresh quote and, if it costs more, sends nothing until a second click. An ambiguous response gets one status read, then **Check status**, with no resend or requote.
- **Planner decision:** operations have no proof of non-admission (no equivalent of `launch_not_admitted`), so a PUT that never arrived leaves that tab on **Check status** until it is closed.
- **For T07:** add both web packages to `transpilePackages`, web dependencies, the React, Query and browser-import lint blocks, and `@source` lines in `apps/web/app/globals.css`. No Archive link yet (T07 names no route); Journal scroll position is not kept across navigation.

## T06 | Live progress client | PLANNER-READY

- **Release:** T05 and settled player `ready`/phase contract; real SSE/polling qualification remains integrated proof.
- **Depth:** PATCH.
- **Requires:** T05.
- **May write:** `packages/web/story-play/src/live/{use-story-events.ts,use-progress-fallback.ts}`, `test/**`.
- **Read:**
  - [FSX §5.2](../../../../designs/open/first-story-experience/E2-CANDIDATE.md#52-mainstream-ui-integration) last bullet;
  - [LWP §4–§5](../../../../designs/open/agent-streaming/E2-CANDIDATE.md#4-ordering-and-reconcile).
- **Algorithm:**
  - **Stream:** one `EventSource('/api/stories/:id/events?owner=<tag>')` per viewed story, with the tag from the page prop. Nothing is accepted until `ready` matches the protocol, tag, tier and story. On a mismatch, close and fall back to a guarded GET.
  - **Events:** a phase event invalidates the story query.
  - **Errors:** a transport `error` marks the connection unavailable and triggers one revalidation GET. The last prose stays, with progress marked stale.
  - **Polling fallback:** 2 s polling runs only for acknowledged admitted work, in a visible tab, with backoff 2 → 5 → 10 s, and stops when the state is terminal or the tab is hidden, offline or denied.
  - **No preview** in the player.
- **Test:**
  - A wrong `ready` closes the stream.
  - An error is not treated as a 401.
  - Polling stops at terminal and hidden.
  - No polling for an unacknowledged command.
- **Stop:** none.

- **T06 done:** `src/live/{use-story-events,use-progress-fallback}.ts`. The client accepts unnamed or named `ready`/`phase`/`heartbeat` frames and reads `type` from the data, so the W6-08 controller may use either. A story with no admission reads `preparing` and would keep polling while visible.
- **Planner decision for T04:** it says progress uses T06's hook, but the stories package may not import the story-play web package, and the hook reads a story view, not a launch status.

## T07 | App routes and package activation | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T02–T06 and the W6-08 API source on main for route activation; the real API for and Change-level proof. Shared `next.config.ts` and manifest edits are serialized. Do not require W6-10b or W6-10 to join first: retain the existing explicit unavailable picker and absent dev controls if their routes have not landed.
- **May write:**
  - `apps/web/app/(authenticated)/{home/{page,loading}.tsx,stories/{page,new/page,launches/[launchId]/page,[storyId]/page,[storyId]/history/page,[storyId]/history/[sequence]/page}.tsx}`;
  - `apps/web/next.config.ts`;
  - `apps/web/package.json` dependencies;
  - `apps/web/eslint` restrictions extended to `packages/web/*` ([architecture boundaries](../../../../../.agents/rules/architecture-boundaries.md#the-web-family--browser-side-packages-owner-decision-2026-12-03) "Activation work").
- **Algorithm:**
  - Each page awaits its params, calls `requireUser`, and renders the screen with the props and the tag. It contains no logic.
  - `loading.tsx` and `error.tsx` exist per segment where FSX names states.
- **Test:**
  - `apps/web` typecheck and build.
  - The lint restriction refuses a server import from a `-web` package.
- **Stop:** none.

- **T07 built:** `/home`, `/stories`, `/stories/new`, `/stories/launches/[launchId]`, `/stories/[storyId]` and its history routes; Home shows Check status over an unresolved launch. `next build` passes. **Open:** browser and real-API behaviour, sign-in landing on `/home`, per-segment error and loading files, no archive route.
- **Corrections (2026-12-07):** developer Inspect and Hold controls on New story, shown only when capabilities report them; loading regions announce text; developer refusals count as pre-admission. The quote request carries no `openingPolicy`, so the screen binds the quote to the policy it was asked under (client side only). Tab keyboard behaviour and heading levels have no test.
