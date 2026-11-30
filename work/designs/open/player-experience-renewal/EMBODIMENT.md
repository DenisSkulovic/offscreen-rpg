# E1 frontend embodiment | composition before feature expansion

**Convergence checkpoint (2026-11-30):** [TARGET §3–4](TARGET.md#3-physical-composition-and-preservation) owns the proposed physical composition and refreshed source map at `8167fcc7c580504fe5fbc58502c711285dce654d`. This earlier source map is retained for provenance; its unresolved Home/reader/layout assumptions do not override TARGET. Reverse caller/style/test census remains incomplete.

**Standing:** historical focused source map plus provisional technical constraints. Product composition is reopened after the owner rejected the first lab; no shared layout, route decision, module/API contract or implementation packet is frozen. [HOME](HOME.md) supersedes previous global chrome assumptions. Baseline `a294e7d67555bc5e4796f77f3165c45e06264467`; read-only. [Product](PRODUCT.md) · [Scope](SCOPE.md) · [Horizon](HORIZON.md).

## 1. Choose a thin composition cutover

The following earlier comparison remains an engineering trade-off, not a selection of visual composition. Compare (A) restyle old StoryFrame and keep its universal book ownership, (B) introduce distinct collection/creation and story compositions within existing routes and retain feature adapters, (C) rewrite web app and data layer. A has low cost but preserves the wrong composition and CSS coupling; C risks losing Next E1 guards and legacy behavior for no product gain. Propose B. Do not create a second web app, route hierarchy, duplicate Query store, generic event system, dependency upgrade, or global provider. Existing `/demo` may share StoryFrame; preserve it unchanged until exact caller census and parity decide what can be removed. Do not impose player chrome on staff/developer routes.

## 2. Inspected physical anchors and candidate responsibility split

| Source at baseline | Observed responsibility and proposed move |
| --- | --- |
| `apps/web/app/(authenticated)/layout.tsx` (`341a13e`) | `requireViewer` + `AuthenticatedQueryProvider`; keep unchanged. Not an authenticated shell presentation owner. |
| `apps/web/app/(authenticated)/stories/page.tsx` (`0fb9dd7`) | Authorized parallel reads, exact infinite-query seeds, OwnerPageBoundary and HydrationBoundary; keep page data boundary. Compose collection chrome within it, not before owner verification. |
| `apps/web/src/features/stories/library/live-story-list.tsx` (`c37fa2e`) | Owner-captured infinite query, dedup, first item featured, raw status and legacy preview copy. Preserve actual data read; presentation should not infer ranking or status. Empty copy must reflect actual prompt launch. |
| `apps/web/app/(authenticated)/stories/new/page.tsx` (`f3ca40a`) | `requireViewer` + owner page boundary; `StoryLaunchForm` receives `presets={[]}`. Preserve guarded route and conditional catalogue, no invented server data. |
| `apps/web/src/features/stories/launch/use-story-launch.ts` (`6e2a331`) | 382 lines, captured PUT/GET, owner fence, phase and ready href. Existing launch semantics stay with feature; split form rendering only after exact caller/test mapping. |
| `apps/web/app/(authenticated)/play/[id]/page.tsx` (`c559f7d`) | UUID check, authorized server read, request Query seed, owner page + Query boundary. Keep this data path and error semantics. |
| `apps/web/src/features/play/view.tsx` (`1ef97c0`) | 418 lines; PlayScene orchestrates current snapshot, command/recovery, history, settings and stage extras. Separate compositional responsibility without copying remote state or redefining command lifecycle. |
| `apps/web/src/features/play/ui/story-frame.tsx` (`100e5a8`) | 297-line book presentation, hash-based mode, slots and focus/arrival behavior. Candidate new player story composition; retain compatibility consumer(s) pending census. |
| `apps/web/src/features/play/history.tsx` (`5307af4`) | 270-line StoryHistoryView; owner-aware paginated read, selected scene, exact historical query, fork component. Keep data/recovery/fork owners; isolate reader/list presentation. |
| `apps/web/src/features/play/use-story-live-updates.ts` (`4ebd225`) | Owner-captured SSE → scoped Query invalidation, GET truth, visibility/revalidation. Keep; not an activity stream. |

These are actual source anchors, not a complete import graph. The exact existing tests, CSS dependencies, public/demo consumers, story list DTO semantics, legacy fork behavior, command types and accessibility contracts must be mapped before final architecture defense. Do not give Cursor an investigation task to resolve them.

## 3. Proposed ownership (not a mandatory new folder per box)

Within `apps/web/src`: collection/creation under `features/stories`; current play/history/status composition under `features/play`; keep feature-specific state in existing model/hooks/API owners. A narrow shared player composition layer (candidate `shared/ui/player-shell` or a small feature-level player shell; choose after import census) holds only presentational layout, navigation and common style roles. Do not assume headers at all. Home and My Stories have distinct jobs; separate or shared environments remain open under HOME.md; evaluate a narrow expandable left navigation and atmospheric layer after the product-space discussions. Actual landing route, shared-shell placement and story-context behavior remain open. Shared UI components accept data/callbacks, do not fetch or authorize. Prefer existing Action/SystemNotice and semantic tokens where adequate; new primitives only after two real consumers or a single indispensable boundary. No future feature registry, dynamic plugin or generalized router. Scoped styles only; no unrelated global CSS change.

| State | Owner and lifetime |
| --- | --- |
| Authenticated identity and incarnation | Existing Next E1 owner fence, page boundary, provider; never shell-local mirror |
| Story identity and Now/Journal location | Route + existing compatible hash; validate server resource; no client truth |
| Published scenes, collections, history | Existing server-authoritative Query keys and typed guarded adapters; no duplicated local snapshot |
| Command/launch | Existing captured exact intent, operation receipt and recovery hook; no useEffect submission or auto retry |
| Historical selection, menus, focus | Feature-local source identity and ephemeral state; reset when actual story/viewer changes |
| Form edits | Existing form owner; supported fields only; no new persistence contract |
| Visual preference | Existing supported preference source; specimen controls are not saved product preferences |

The proposed composition must allow local feature successors to replace own reader/list/creation content without changing shared auth, transport, or each other's styles. Freeze small layout props only when a consumer needs them. A future Creative Library is a distinct feature environment, not an empty package. A new World/You section consumes an authorized projection, not raw Library data. Shared joins: shell/nav and common styles once, collection and creation follow that shared boundary, story and history share one serialized PlayScene composition join; D07 owns real renewed API bindings, reconcile overlapping route files explicitly.

## 4. Evidence to finish this design

The standalone specimen is rejected as a product baseline; its historical tests are not proof of the new Home or reader. Before defense: inspect exact `StoryFrame` callers, affected route/error/loading files, CSS scope and shared UI components, DTO/schema/labels, command and recovery call graph, fork eligibility/refusal and affected tests; settle the physical module and import direction, precise current behavior parity and exact source proof schedule. Confirm that the route and owner fences do not move. Record any affected native C2 requirement rather than silently bypassing it. Use [Scope P1–P6](SCOPE.md) as the proposed proof owners. No production authorization, browser/native product proof, paid provider, new backend contract or implementation commission follows from the specimen.
