# W6-09 | First-story web journey

**State: commissioned under the Wave VI group; releases are in the [group register](../EPIC.md#construction-state-and-dispatch-2026-12-07).** [Group](../EPIC.md). Implementation branch `implementation/wave-vi-first-playable`; Change branch `change/w6-09-first-story-web`. Dispatch only under the group commission; no deployment or integration into main is authorized.

- **Kind:** implementation.
- **Authority:** owner ratification of the Wave VI designs and shared contracts at `7aa286d42` (2026-12-06), scope: design, canon promotion and construction planning.

**Outcome.** A signed-in player can go Home → New story → Begin → launch status → Open first scene → choose → Journal through ordinary Next 16 pages that mount two capability web packages, [FSX §2–§5](../../first-story-experience/E2-CANDIDATE.md#2-journey-and-screens). Recovery after a lost acknowledgement never resubmits.

**Measurable postconditions:**

- Every FSX §2 surface renders its populated, empty, loading, error and refusal states from the W6-08 API, using Server Components for initial reads.
- The lost-acknowledgement protocol ([FSX §5.1](../../first-story-experience/E2-CANDIDATE.md#51-lost-acknowledgement-protocol)) holds under a dropped response. The client does exactly one status GET, then shows **Check status**. It sends no second PUT and mints no new id.
- `OwnerScope` remounts with an empty `QueryClient` when the tag changes, and no old-tag request is sent afterwards.
- Live progress uses the player SSE stream, with 2 s foreground polling only for acknowledged admitted work when SSE is unavailable.

## Authority and baseline

- **Design:**
  - [FSX §2–§7, §10](../../first-story-experience/E2-CANDIDATE.md#2-journey-and-screens);
  - [LWP §5](../../live-writer-progress/E2-CANDIDATE.md#5-client-fallback), client fallback;
  - [PLIB §2.1](../../product-library/E2-CANDIDATE.md#21-creation-the-exact-reference-picker-composed-by-fsx), the picker composed inside the creation form;
  - [shared contracts §5](../../CONVERGENCE.md#5-creative-settings) (Customize).
- **Rules:**
  - [architecture boundaries, web family](../../../../../../../.agents/rules/architecture-boundaries.md#the-web-family--browser-side-packages);
  - [stack web](../../../../../../../.agents/rules/stack-web.md).
- **Baseline:** latest main with accepted ownerTag source incorporated. Each screen consumes the actual committed owner DTOs; do not wait for the complete W6-08 join to author source. Final activation and proof consume the actual joined API. Source facts are in [SOURCE-MAP](SOURCE-MAP.md). Library and dev controls retain their explicit unavailable/absent behavior until their own routes land; no mutual whole-Change join dependency.

## Predecessors (exact postconditions consumed)

| Predecessor | Consumed                                                                                                                                                                                                                                                                                              |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W6-08       | T01 consumes accepted `ownerTag` on `/me` (present on the refreshed target); T02/T03/T05 consume their owning `./schemas` from T03; T06 consumes player SSE `ready`/phase contract. Actual FSX routes and command semantics are prerequisites for T07 activation and join, not all source authorship. |
| W6-10b      | `GET /api/collections?usableAsStoryReference=true` (the picker list). Only T03's picker sub-step needs it, and the rest of the form proceeds without it                                                                                                                                               |
| W6-10       | `GET /api/dev/capabilities` → `{inspect, hold}` (404 outside the development POC). Only the developer controls need it; absent means no controls                                                                                                                                                      |

## Scope

- **Owned:**
  - `packages/web/stories/**` (`@offscreen/stories-web`): Home, My Stories, New story with the picker, and launch status;
  - `packages/web/story-play/**` (`@offscreen/story-play-web`): Now, choice, opening cost review, retry, Journal and live progress;
  - `packages/web/authn/src/{components/sign-in-button.tsx,owner-scope.tsx}` (callback `/home`, the return-path allowlist and the tag-scoped `QueryClient`, mounted only by the app layout; capability packages never import it);
  - `apps/web/src/server/session.ts` (`requireUser` returns the tag);
  - `apps/web/app/(authenticated)/{layout.tsx,home/**,stories/**}` excluding `stories/[storyId]/archive/**`;
  - `apps/web/next.config.ts` `transpilePackages`;
  - `pnpm-workspace.yaml` catalog entry `@tanstack/react-query` (custodian).
- **Excluded:**
  - the archive route and viewer (W6-10b);
  - the dev workbench route (W6-10);
  - the developer controls on New story (**Hold after initialization**, **Inspect**). They render only when `GET /api/dev/capabilities` from [W6-10](../w6-10-workbench/ISSUE.md) reports the capability; this Change renders them behind that answer;
  - spoiler UI (none in the POC);
  - Playwright installation (W6-11; [SOURCE-MAP](SOURCE-MAP.md#gaps)).

## Collisions

- `apps/web/app/(authenticated)/stories/[storyId]/`: W6-10b adds `archive/`. Disjoint files, but the shared layout is this Change's.
- `apps/web/next.config.ts` `transpilePackages`: W6-10 and W6-10b each add their packages. Serialize joins.
- `pnpm-workspace.yaml` and the lockfile belong to the custodian.

## Route

- **Tasks:** [TASKS](SUBTASKS.md), T01–T07.
- **Proof:** [PROOF](VERIFICATION.md).
- **Size:** seven tasks. The two packages follow FSX §7's split by backend capability.

## Design-level acceptance left open

- The provider-free browser journey through the real API ([FSX §10](../../first-story-experience/E2-CANDIDATE.md#10-proof-cases-all-not-run) last row) and the 320 px, zoom and keyboard checks in a real browser are W6-11 joint acceptance. The repository has no Playwright harness ([stack web, testing](../../../../../../../.agents/rules/stack-web.md#testing): "once a deployed-like stack exists").
- Product acceptance of Customize and the reader (FSX, owner).
- UI-D01 G06 activation stays held.

## Planned specification and implementation delta | planned-impact.v1

| Plane     | Disposition                                                                                                                                                                                                   | Evidence                 |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Product   | unchanged: implements ratified FSX screens                                                                                                                                                                    | owner ratification       |
| Technical | unchanged                                                                                                                                                                                                     | n/a                      |
| Code      | changed (files above). Negative: no route handler or server action as a backend, no client store library, no `dangerouslySetInnerHTML`, no session token or owner tag in storage, no automatic mutation retry | [PROOF](VERIFICATION.md) |
| Related   | group README register; `packages/web/README` family list at closure                                                                                                                                           | link health              |

## Reconciliation ledger (required before Done)

At closure:

- the group README register;
- the CONVERGENCE §9 row for the web journey;
- the UI-D01 G06 note that the guarded protocol exists (activation still held).
