# Wave VI | First-story journey: central end-to-end walkthrough

**Standing:** central preparation, 2026-12-05, `main` `6bec7e47f` (clean; other checkouts' dirty paths unobserved); corrected after the independent review at `8694e7ba4` ([README §8](README.md#8-independent-review-disposition-2026-12-05)). **Candidate design material only.** Central coordination lays out what the designs must cover; it does not design them. Every route, payload, state name, screen and sequence below is an **illustrative starting hypothesis** that the dedicated designer owns and may replace wholesale. The routes, payloads, state names and screens below are real-shaped proposals for the dedicated designers to accept, change or reject. They are not approved interfaces, not implemented, and nothing here ran. Existing product requirements and ratified Wave V decisions are preserved; where this walkthrough needs something they do not settle, it names the decision and its owner instead of choosing.

**Read with:** [README](README.md) (batch, ownership, decisions) · [COVERAGE](COVERAGE.md) (per-step source / Wave V / gap map and construction feedback) · [launch prompts](LAUNCH-PROMPTS.md).

## 0. Conventions used in the examples

- **Stack (selected, not reopened):** Next.js 16 App Router + React in `apps/web` with feature packages in `packages/web/*`; shadcn/Base UI and Tailwind v4 from `@offscreen/design-system`; TanStack Query v5 where client server-state is genuinely needed ([stack-web](../../../../.agents/rules/stack-web.md)); NestJS 12 in `apps/api` as the only backend; domain logic in `packages/domain/{stories,story-play,storyteller}` and `packages/platform/document-collections` (Wave V ratified map). No Next route handlers or server actions that duplicate API logic.
- **Session:** Better Auth GitHub session cookie on the same origin (actual source: `packages/web/authn/src/auth-client.ts`, `apps/api/src/modules/auth/auth.guard.ts`). Server components read the API with the forwarded cookie as `apps/web/src/server/session.ts` already does; browser calls go to same-origin `/api/*` (dev rewrite, gateway in deployments).
- **HTTP precedents kept from the canonical [HTTP contract](../../../../docs/technical/platform/http-api-and-client-contracts.md):** client-minted operation UUID on idempotent `PUT`; `202` is admission, not a committed result; `GET` is the only committed truth; SSE carries hints and progress, never committed scene content; a lost acknowledgement is recovered by reading the same operation, never by resubmitting a new one. (That document still describes the demolished pre-reset stories routes; reconciliation is CF-8 in COVERAGE.)
- **Data:** IDs are UUIDv7 strings; amounts are illustrative credits; text is shortened with `…`.

## 1. State model the screens render (illustrative)

Two owners, two facts. Stories owns the story resource; Story Play owns launch/decision admission, attempts and publications. The web derives one **play view** from a single `GET`.

```text
Launch (opening admission, sequence 0)                 Decision admission (sequence n ≥ 1)
 queued ─▶ initializing ─▶ initialized ─┬─▶ opening ─▶ published     queued ─▶ writing ─▶ published
                │               │        │                │                        │
                │          (dev hold:    │                │                        ├─▶ held (unknown outcome; no reroll)
                │      waits for Start)  │                │                        └─▶ failed_known ─▶ (Try again = same choice, O2)
                └─▶ held / failed_known ─┴────────────────┘
```

| Play view `phase` | Meaning | Player UI | Paid work may run? |
| --- | --- | --- | --- |
| `launching` | admission accepted, no attempt progress yet | "Preparing your story…" | admitted, not yet dispatched |
| `initializing` | creative initialization mission running | progress (coarse) | yes, under the admitted envelope |
| `initialized` | foundation committed, opening not yet published. **Production: transient** (opening continues automatically). **Dev hold: durable until Start.** | production: same progress; dev: **Start opening** | production yes; dev hold no |
| `opening` / `writing` | writer mission running | progress, passage not shown until published | yes |
| `awaiting_choice` | latest publication offers 2–5 intentions | passage + intentions | no |
| `held` | outcome unknown or blocked publication; never auto-regenerated | honest held message, no Try again until resolved | no new dispatch |
| `failed` | known failure; retry eligible only after affirmative proof (CAM E1 §9.3) | Try again (same choice/premise) | only on explicit retry |

**Reconciliation of the single-launch preference (hypothesis for D-1, owner decides; lifecycle design open):** canonical product is binding: *"Submitting Play or a Story Prompt creates one durable launch operation … Opening is navigation, not a second launch or approval; no … extra Start ceremony"* ([entry-and-onboarding.md:49–51](../../../../docs/product/experience/entry-and-onboarding.md), :130; also [STORIES-DIRECTION:28](../../open/campaign/STORIES-DIRECTION.md), [CAM E1 §2](../../open/campaign/E1-STORIES-PLAY.md)). The owner's explicit development flow (initialize → ready → Start) is therefore modelled as **one launch with two logical phases and a durable `initialized` checkpoint**, where production continues automatically and an authorized developer may create the launch with `openingPolicy: "hold-after-initialization"`. The hold is a development capability, not a second production gate; ordinary players never see a Start button. The success state still exposes **Open first scene** as navigation. The checkpoint is useful in production too: a crash after initialization committed resumes at the opening instead of regenerating initialization (no duplicate spend). The funding consequence of a long dev hold is decision D-1b.

Creative initialization is a **meaningful creative operation**, not a technical checkpoint: the Storyteller interprets the premise and establishes useful foundations (for example `creative-direction.md`, `setting.md`, `characters/bob.md`, `groups/lagoon-union.md`, `plans/possible-developments.md`; illustrative, no mandatory template or file quota), and the opening-scene mission then reads them, writes the passage, offers intentions and publishes. **Open lifecycle design (CF-1, owners CAM + DUR + FSX):** WVW-07 already plans `story_play_admission.purpose ∈ {initialization, continuation}` with `UNIQUE(story_id, base_sequence)`; the opening is a further creative mission inside that lifecycle. Its admission identity, attempt identity, publication semantics (is the foundation a committed non-playable edition?) and funding boundary must be designed before the affected tables are built; adding an `initialized` value to an enum is not a design. Whether an ordinary player may one day deliberately prepare a story and start it later is an **open future product question**, neither adopted nor prohibited; automatic continuation is the ordinary production default for now.

## 2. Walkthrough

Each step lists screen, request/response, authority, state change, owner operation, package, live behavior, and the main negative paths.

### Step 1 | Sign in

- **Screen:** existing `/sign-in` (`packages/web/authn/src/sign-in-screen.tsx`). Change: `callbackURL` becomes `/home` instead of `/account` (FSX). Preserve a prompt typed before sign-in ([entry-and-onboarding.md:11–16](../../../../docs/product/experience/entry-and-onboarding.md)): the public landing keeps it in `sessionStorage` and the creation screen restores it after sign-in (no server write before authentication).
- **Request:** existing `POST /api/auth/sign-in/social {provider:"github", callbackURL:"/home"}` → Better Auth redirect → `GET /api/auth/callback/github` → session cookie.
- **Negative:** OAuth error returns to `/sign-in?error=signin` (existing). Expired session on any later page → `requireUser()` redirects to `/sign-in` (existing). A 503 from the session backend is shown as unavailable, not as signed-out (existing guard behavior).

### Step 2 | Authenticated Home

- **Screen:** `apps/web/app/(authenticated)/home/page.tsx` (server component) rendering a `HomeScreen` from a web feature package. One dominant action plus a bounded recent list:

```text
┌ Offscreen ───────────────────────────────── Denis ▾ ┐
│  Continue: "The Lagoon Union"   [Continue ▸]         │   ← only when an eligible playable story exists
│  Recent: Lagoon Union · Salt Archive · (draft) Bah   │
│  [ New story ]   [ All stories ]                     │
└──────────────────────────────────────────────────────┘
```

- **Request:** `GET /api/stories?limit=5` (server-side fetch with the forwarded cookie).

```json
{ "items": [
  { "storyId": "0193a7c2-6f1e-7d4a-9b1e-2c4f8e5a1b10", "title": "The Lagoon Union",
    "launch": { "status": "published" }, "play": { "phase": "awaiting_choice", "publicationSequence": 3 },
    "storyteller": { "name": "Earnest Absurdist", "builtin": true },
    "lastPlayedAt": "2026-12-05T18:42:10Z" } ],
  "nextCursor": null }
```

- **Authority:** session user; Stories lists only stories where the user is a member (AUTHZ per owner).
- **Decision D-5 (owner):** canonical PX-D01 Home forbids *tracked last-played* ([entry-and-onboarding.md:20](../../../../docs/product/experience/entry-and-onboarding.md)) while [STORIES-DIRECTION:28, :63](../../open/campaign/STORIES-DIRECTION.md) proposes per-member `last_played_at` updated on explicit enter-play or accepted choice. FSX presents both; the example assumes the STORIES-DIRECTION variant.
- **Negative:** list read fails → show "Stories unavailable, retry", never "You have no stories" (pending/error reads do not prove emptiness). No GET writes recency.

### Step 3 | Continue or create

- **Continue** navigates to `/stories/{storyId}` (navigation only; no command). **New story** navigates to `/stories/new`.
- Recency update (if D-5 selects it) is a separate explicit command when play is entered or a choice is accepted, never on GET.

### Steps 4–6 | Story Prompt, Storyteller profile, optional prompt template and references

- **Screen:** `/stories/new`, one form, no wizard, no mandatory title, profile, rules or preview:

```text
Story prompt  [ I play Bob, a tired fisherman who discovers that the fish in his …   ]  (up to 24,000)
Start from an example ▾  (optional: reviewed built-in prompt templates; choosing one fills the text, which stays editable)
Storyteller   Earnest Absurdist (default) ▾          ← optional selector with a preselected built-in default (D-6)
References    + Add a reference collection (optional, up to 4)
Estimated cost: up to 40 credits (from your allowance)          [ Begin story ]
Dev only:  ☐ Hold after initialization (I will start the opening myself)
```

- **Reads (server component, parallel):**
  - `GET /api/storyteller/profiles?selectable=true` →
    ```json
    { "default": { "profileId": "0193a7…01", "revisionId": "0193a7…11" },
      "items": [ { "profileId": "0193a7…01", "revisionId": "0193a7…11", "name": "Earnest Absurdist", "kind": "builtin", "summary": "Dry humor, grounded sensory detail…" },
                 { "profileId": "0193b0…02", "revisionId": "0193b0…22", "name": "My grim maritime", "kind": "custom" } ] }
    ```
  - `GET /api/starter/prompt-templates` → `{ "items": [{ "templateId": "lagoon-union", "version": 1, "title": "The fish have unionized", "text": "I play Bob, a tired fisherman…" }] }` (SCP-D01 owns the catalogue and its provenance; **never client-faked**, [entry-and-onboarding.md:68](../../../../docs/product/experience/entry-and-onboarding.md)).
  - `GET /api/collections?usableAsStoryReference=true` → collections the user may adopt, each with its current exact edition (PLIB-D01 first-story slice over LIB adoption validation).
  - `POST /api/stories/launch-quotes {profile, references, openingPolicy}` → `{ "quoteId": "0193c1…", "maxCharge": { "credits": 40 }, "expiresAt": "…" }` (DUR-D01 owns quote and consent; the consent is folded into **Begin story**, not a second step, CAM E1 §9.3).
- **Decision D-6 (owner):** [vision.md:71–77](../../../../docs/product/foundations/vision.md) and [entry-and-onboarding.md:45](../../../../docs/product/experience/entry-and-onboarding.md) say *no profile picker*; the owner now asks for profile selection with a built-in default. Proposal: an optional, preselected control that never blocks creation; amend canon at FSX ratification.
- **Decision D-7 (owner):** prompt templates (prefill text, provenance recorded) versus prepared experiences (a complete composition with verbatim opening, [library-and-workbench.md:82](../../../../docs/product/storyteller/library-and-workbench.md), [vision.md:79](../../../../docs/product/foundations/vision.md)). Prepared experiences stay required product scope; SCP-D01 decides whether one is in the first starter catalogue.
- **Negative:** premise over 24,000 UTF-16 units → inline refusal before submit and `422 premise_too_long` server-side. Empty premise is allowed only with a template or prepared experience. A stale profile revision or a reference that is no longer adoptable → `409 selection_stale` with the fresh option; nothing is created. Arbitrary or hostile premise text is creative input only; it never grants tools, authority or spend.

### Step 7 | Create the story and its deterministic resources

- **Command:** the browser mints `launchId` once per form submission and keeps it (sessionStorage) until a terminal response.

```http
PUT /api/stories/launches/0193c2d4-8a10-7e55-a1c0-5b7e9d3f4a21
Content-Type: application/json

{ "premise": "I play Bob, a tired fisherman who discovers that the fish in his lagoon have formed a labor union. Keep it funny but earnest.",
  "promptTemplate": { "templateId": "lagoon-union", "version": 1 },
  "profile": { "profileId": "0193a7…01", "revisionId": "0193a7…11" },
  "references": [ { "collectionId": "0193a0…f1", "edition": 17 } ],
  "quoteId": "0193c1…", "openingPolicy": "continue" }
```

```http
HTTP/1.1 202 Accepted
{ "launchId": "0193c2d4-…", "storyId": "0193a7c2-…", "status": "queued", "statusUrl": "/api/stories/launches/0193c2d4-…" }
```

- **Server sequence (one native transaction, finance first, CAM E1 §6 lock order):** Usage T0 admission against the quote (DUR) → Stories `createStoryInTransaction` (story, owner member with play, immutable configuration capturing premise verbatim, profile pin, template provenance, adoption pins) → Collections `createManagedCollection` (edition 0) → Story Play opening admission (sequence 0, `launchId` as actor-scoped key, `openingPolicy`) → commit → start durable execution (Temporal start with deterministic workflow ID derived from the admission).
- **Authority:** verified session user becomes owner/member; `openingPolicy: "hold-after-initialization"` additionally requires the dev capability (D-2), else `403 dev_capability_required`.
- **Negative paths:** the server must be idempotent for the same `launchId` (a transport-level duplicate yields the same story and no second charge, including **concurrent** duplicates). Same `launchId` with a different body → `409 launch_conflict`. Insufficient allowance or expired quote → `402/409` with no story created. A lost response is **not** recovered by resubmitting; see step 14.

### Step 8 | Creative initialization and progress

- **Screen:** `/stories/{storyId}` renders the launch progress panel while `phase ∈ {launching, initializing, opening}`.
- **Reads:** `GET /api/stories/{storyId}` (truth) and `GET /api/stories/{storyId}/events` (SSE, player tier).

```text
event: progress
id: 0193a7c2-…:a1:7
data: {"admission":"opening","attempt":1,"phase":"initializing","stepsCompleted":3,"lastActivity":"writing documents","updatedAt":"…"}

event: committed-view
id: 0193a7c2-…:v:2
data: {"storyId":"0193a7c2-…","viewVersion":2}
```

- **Player tier shows only coarse durable progress** (phase, step count, generic activity label). It never shows provisional text, file names of private notes, plans or spoilers. The developer tier is step 11.
- **Live update classes (LWP-D01 owns the contract):** committed (GET only; SSE `committed-view` hint), durable progress (persisted, replayable after reconnect), provisional preview (ephemeral, dev tier only, never acceptance).

### Step 9 | Initialized, ready to start

- **Production (`continue`):** `initialized` is a transient durable checkpoint; the opening mission is admitted automatically under the same launch. The player sees continuous progress, then **Open first scene**.
- **Development (`hold-after-initialization`):** `GET /api/stories/{id}` returns

```json
{ "storyId": "0193a7c2-…", "launch": { "launchId": "0193c2d4-…", "status": "initialized", "hold": { "since": "…", "expiresAt": "…" } },
  "play": { "phase": "initialized", "foundation": { "collectionEdition": 1, "documents": 6 } },
  "actions": { "startOpening": { "method": "PUT", "href": "/api/stories/0193a7c2-…/opening-start/{operationId}" } } }
```

- The workbench (step 11) can inspect the committed foundation documents (`creative-direction.md`, `setting.md`, `characters/bob.md`, …, walkthrough [01](../domain-wave-v/walkthroughs/01-story-creation.md)) before starting.
- **Negative:** initialization fails known → `failed` with Try again (same premise and launch slot, no new story). Unknown → `held`. Hold expiry behavior is D-1b.

### Step 10 | Start the opening (development only)

```http
PUT /api/stories/0193a7c2-…/opening-start/0193c3aa-…
{ "quoteId": "<open: required if Start needs new funding>", "…": "<open: consent fields>" }
→ 202 { "status": "opening", "attempt": 1 }
```

- Authority: dev capability + story membership with play. Refused with `409 not_initialized` in any other phase.
- **Open (CF-11, DUR + FSX; not for an implementation agent):** whether any initialization reservation remains held during the hold, whether Start requires a new financial admission and quote, how consent is expressed in this single action, and how duplicate or concurrent Start requests resolve. The body above is a placeholder, not a contract.

### Step 11 | Observe the writer generating (Developer Story Workbench)

- **Screen:** `/dev/stories/{storyId}` (separate route group, gated by the dev capability; DWB-D01). Coding-agent-style layout:

```text
┌ Story: The Lagoon Union ── attempt opening#1 ── running ── 12.4k in / 3.1k out tok · ≤40 cr ┐
│ Files (committed C@1 | working | scratch | drafts)  │ Timeline                                     │
│  ▸ creative-direction.md                            │  step 1  read_file setting.md (1–80)          │
│  ▸ characters/bob.md        M +4 −1                 │  step 2  skill "opening-scene" v3 loaded       │
│  ▸ manuscript/0001.md       A (candidate)           │  step 3  write_file manuscript/0001.md         │
│  ▸ scratch/beats.md         (scratch, never pub.)   │  step 4  edit_file characters/bob.md  ✓        │
│ References: folklore@17 (adopted, read-only)        │  reasoning summary (provider-supplied) …       │
│                                                     │  ▌ preview: "The morning Bob found the …"     │
│ Diff  characters/bob.md  C@1 → working              │  outcome: pending                              │
└─────────────────────────────────────────────────────┴───────────────────────────────────────────────┘
```

- **Reads:** `GET /api/dev/stories/{id}/inspection` (snapshot: attempts, steps, tool calls/results, files per area with revisions, usage) and `GET /api/dev/stories/{id}/events` (SSE, dev tier: durable step/tool events plus provisional `preview` text deltas with resumable IDs).

```text
event: tool-result
id: 0193a7c2-…:a1:s4:t1
data: {"step":4,"tool":"edit_file","input":{"path":"/working/characters/bob.md","old_string":"…","new_string":"…"},"outcome":"accepted","receipt":{"revision":3}}

event: preview
id: 0193a7c2-…:a1:s5:p12
data: {"step":5,"textDelta":"The morning Bob found the …","provisional":true}
```

- **Purpose:** observe the Storyteller's creative behavior: whether it reads character documents, invents lore instead of investigating existing lore, retrieves unnecessarily, loads irrelevant skills or rewrites half the corpus each turn. **Priority:** tool calls, file changes, selected publications, research delegation, context consumption and cost come before sophisticated streaming effects.
- **Shows only what exists:** provider-supplied reasoning summaries when the route returns them, explicit plan/scratch files, skills loaded, child research runs, tool calls/results, token and cost. **No hidden chain-of-thought** is requested or reconstructed; missing instrumentation is shown as unknown ([ai-engineering-and-investigation.md](../../../../docs/product/admin/ai-engineering-and-investigation.md)).
- **Authority:** dev inspection is a separate, audited grant (D-2), not implied by story ownership. Writer-private material (plans, possibilities, scratch) is otherwise never shown to the story owner.

### Step 12 | Read the committed passage and choose an intention

- **Screen:** `/stories/{storyId}` in `awaiting_choice`: passage from `GET`, intentions listed once each.

```json
{ "play": { "phase": "awaiting_choice",
    "publication": { "publicationId": "0193a8…p1", "sequence": 1,
      "passage": { "documentId": "0193a8…m1", "text": "The morning Bob found the union notice nailed to his dock…" },
      "decision": { "decisionId": "0193a8…d1", "options": [
        { "optionId": "o1", "label": "Read the notice aloud to the gulls" },
        { "optionId": "o2", "label": "Demand to see the shop steward" },
        { "optionId": "o3", "label": "Pretend he saw nothing and go fishing" } ] } } } }
```

```http
PUT /api/stories/0193a7c2-…/decisions/0193c4b1-…
{ "decisionId": "0193a8…d1", "optionId": "o2", "expectedPublicationId": "0193a8…p1", "quoteId": "0193c4…" }
→ 202 { "status": "queued", "admission": { "sequence": 2 } }
```

- **Negative:** identical replay → same 202; different option with same operation ID → 409; stale `expectedPublicationId` (another tab already chose) → `409 decision_superseded` with the current publication; a historical offer is never executable ([play-and-decisions.md](../../../../docs/product/experience/play-and-decisions.md)).

### Step 13 | Subsequent missions, document changes and publication

- Same progress model as step 8. On publication the SSE `committed-view` hint triggers `GET`. Publication is atomic: passage document plus selected supporting-document changes in one managed edition (Wave V CAM-E2-D2, LIB managed publication). The dev workbench shows the **exact selected publication changes** (documents added/modified/removed, edition N → N+1) and what stayed scratch or became a retained draft.
- **History:** `/stories/{storyId}/history` reads `GET /api/stories/{id}/publications?cursor=…&showSpoilers=false` (WVW-08 archive read; spoiler preference persistence PD-11 belongs to FSX).

### Step 14 | Reload, leave and return

| Situation | Client behavior | Server guarantee |
| --- | --- | --- |
| Reload or lost acknowledgement during launch | Read `launchId` from sessionStorage and perform **one status read** `GET /api/stories/launches/{launchId}`. Never resubmit the launch as recovery ([entry-and-onboarding.md:55–57](../../../../docs/product/experience/entry-and-onboarding.md)). A 404, an unavailable read or an expired/cleared local pointer is **not** proof that nothing was admitted: show the preserved prompt with an explicit **Check status**, no automatic resend | same story, one charge; server idempotency still guards transport-level duplicates |
| Leave and return later | Home lists the story; `/stories/{id}` renders from `GET` | durable phase from Story Play |
| SSE disconnect | `EventSource` reconnects with `Last-Event-ID`; on `stream-reset` or gap, refetch snapshot | durable progress replay bounded; previews may be lost |
| Two tabs choose | second gets `409 decision_superseded` | one admission per boundary |
| Worker crash mid-mission | UI keeps showing progress/held | per-step Activities resume; sealed results recovered, never regenerated; unknown → held |
| Session expired | redirect to sign-in, then back to the same URL | no state lost |

## 3. Package and process map (proposal; ratified Wave V owners reused)

```mermaid
graph LR
  B[Browser] -->|same-origin /api| GW[apps/api NestJS]
  W[apps/web Next.js] -->|SSR fetch + cookie| GW
  W --> WP[packages/web/stories + story-workbench]
  GW --> ST[domain/stories]
  GW --> SP[domain/story-play]
  GW --> STO[domain/storyteller]
  GW --> DC[platform/document-collections]
  GW --> U[commerce/usage + entitlements]
  SP --> ST --> STO
  ST --> DC
  SP -->|start workflow| T[(Temporal)]
  WK[apps/worker host] -->|per-step Activities| SP
  SP --> AG[ai/agents turn core + Mastra tools]
  AG --> M[ai/models generation]
  SP -.progress/hints.-> BUS[(LWP-selected delivery: PG NOTIFY / Redis)]
  BUS -.-> GW
```

The web feature package names are placeholders for FSX/DWB under the architecture laws. `apps/*` stay composition roots.
