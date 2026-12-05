# Wave VI | Coverage map and construction feedback

**Standing:** central preparation, 2026-12-05, `main` `6bec7e47f`. Source facts were read from the tree at that revision (no build or test ran). "WVW" refers to the PLANNED, uncommissioned [Wave V writer batch](../../../changes/open/wave-v-writer/README.md); nothing in it exists in source yet.

## 1. Actual source today

- **Working:** GitHub sign-in through Better Auth (`packages/platform/authn/src/auth.ts`, `packages/web/authn/src/sign-in-screen.tsx`), `/account` (`apps/web/app/(authenticated)/account/page.tsx`), `GET /api/me` (`apps/api/src/modules/auth/identity.controller.ts`), health probes. Same-origin browser → API (dev rewrite in `apps/web/next.config.ts`); server components forward the cookie (`apps/web/src/server/session.ts`).
- **Built but unwired:** `ai/agents` (`runTurn`, composition, local tools), `ai/models` (private generation loop, no export), `commerce/usage`, `commerce/entitlements`, `domain/content-packages` (pure prepare/validate of world/rule/start packages), `foundation/{cache,object-storage,text-versioning}`.
- **Absent:** every story table, route and screen; any SSE/EventSource/WebSocket code; Redis pub/sub; TanStack Query; a Worker workload (`apps/worker/src/main.ts` exits 1); any staff/developer role (the staff step-up and stories SSE hub were demolished in the HOR reset, `861fd1435`, `0e068a1ab`).
- **Content:** `content/rules/srd-5.2.1-subset`, `content/worlds/vvardenfell-poc`, `content/starts/seyda-neen-prisoner`. No profiles, prompt templates, skills or reference collections. **Risk:** the world and start use names from a commercial game setting (Vvardenfell, Seyda Neen); they are fine as an engineering fixture but should not ship as starter content. SCP-D01 records this for the owner.

## 2. Per-step map

Legend: **E** implemented source · **R** ratified Wave V scope (E2 candidate §10) · **P** pending WVW construction · **G** missing contract · owner = next-wave design.

| Step | E | R / P | G (missing) | Owner |
| --- | --- | --- | --- | --- |
| 1 Sign in | Yes | — | callback to `/home`; prompt preservation across sign-in | FSX |
| 2 Home | No | Stories identity/members (P WVW-04); recency **held** in WVW | list-stories read, recency rule (D-5), Home screen, HTTP | FSX, CAM |
| 3 Continue / create | No | — | navigation and recency command | FSX |
| 4 Prompt | No | premise capture verbatim, 24,000 limit (R, P WVW-04) | form, validation errors, HTTP | FSX |
| 5 Profile | No | profiles, revision CAS, `requireSelectableProfileInTransaction`, `builtin_key` (P WVW-03) | **built-in publisher and default selection held in WVW-03**; selectable-profiles read | SCP, FSX |
| 6 Template / references | Partial (content-packages, pure) | adoption validation (P WVW-01), pins in configuration (P WVW-04) | prompt-template catalogue and provenance; adoptable-collections read; reviewed content | SCP, PLIB, FSX |
| 7 Create | No | create story + managed collection with `story_receipt` operation replay (P WVW-04 T02); admission (P WVW-07) | concurrent duplicate protection and end-to-end atomic launch admission; launch status read; T0 + quote/consent (held, step 5) | FSX, CAM, DUR |
| 8 Initialization + progress | No | creative initialization mission (R; P WVW-08/09 scripted) | durable execution (held step 5), **progress record**, SSE | DUR, LWP, FSX |
| 9 Ready | No | admission purposes `initialization`/`continuation` (P WVW-07) | **initialization → opening lifecycle: admission, attempt, publication and funding identity (CF-1)** | CAM, DUR, FSX |
| 10 Start (dev) | No | — | hold policy, dev capability (D-2), Start funding/consent/duplicates (CF-11) | DUR, FSX, DWB, AUTHZ |
| 11 Observe writer | No | turn core, Mastra tools, working custody (P WVW-05/07/08) | inspection read model over existing evidence (CF-4), preview stream, dev authorization, diagnostic retention (CF-5) | DWB, LWP, DUR |
| 12 Read and choose | No | publication with offered intentions, archive read (P WVW-08) | decision HTTP, quote/consent per choice (held) | FSX, CAM, DUR |
| 13 Later missions + publication | No | atomic publication, documents at hand (P WVW-08) | paid publication (held: seam C, CAM-Q6) | DUR, CAM |
| 14 Recovery | No | sealed recovery, no regeneration (R) | status reconciliation by the same operation (no resubmission), reconnect, held/failed UX | FSX, LWP, DUR |

**Summary:** step 1 is done; steps 4–7 and 12–13 have ratified domain owners pending construction; steps 2, 3, 8–11 and 14 lack contracts; real execution of 8–13 is held behind DUR (step 5) and separate paid-call/Worker authorizations.

## 3. Construction feedback (before dependent interfaces freeze)

These are **questions to the WVW planner/reviewer and owner**, not edits to the planned packets. Each names the latest safe point.

| ID | Finding | Affects | Latest safe point | Proposed handling |
| --- | --- | --- | --- | --- |
| CF-1 (High) | Initialization → opening lifecycle. WVW-07 plans `purpose ∈ {initialization, continuation}` with `UNIQUE(story_id, base_sequence)`; the opening-scene mission is a further creative mission inside that lifecycle. Its admission identity, attempt identity, publication semantics (committed non-playable foundation edition or not) and funding boundary are undesigned; an `initialized` enum value is not sufficient | WVW-07 admission/attempt schema, WVW-08 publication, WVW-09 scenario | before WVW-07 migration is generated | CAM + DUR + FSX design it; owner decides D-1; WVW packets amended through their own review |
| CF-2 (Medium) | **Correction:** WVW-04 T02 already specifies `story_receipt`, an operation ID and same-key/same-digest replay (different digest → `operation-conflict`). Still under-specified: concurrent duplicate protection, the exact uniqueness constraint, and end-to-end atomic launch admission across Usage T0, Stories and Story Play (CAM E1 specimen A) | WVW-04 T02, WVW-07 admission | before WVW-04 dispatch | CAM confirms constraint and concurrency proof; FSX maps the HTTP launch ID onto the existing operation ID |
| CF-3 | Built-in profile/skill publisher and default selection are held in WVW-03, yet a default profile is required to create the first story | WVW-03 successor | before the first creatable story (not before WVW-03) | SCP-D01 designs publisher + default; a follow-on Change after WVW-03 |
| CF-4 (Medium) | Progress and inspection evidence. The attempt row only has `status`. Before any progress table or event infrastructure, inventory what Agents (outcome recorder), Temporal history, Models, Usage and working-file receipts already record. A reliable player progress projection and a comprehensive developer investigation surface are different requirements; neither presumes a second event-sourced execution system | WVW-07/08 (in-process runner), step 5 | before WVW-08 writer composition freezes | LWP + DWB + DUR investigate; keep the existing outcome-recorder hook reachable from Story Play meanwhile |
| CF-5 (High) | WSP-E2-D3 host cleanup after affirmative settlement removes working bodies, scratch and diffs the workbench promises for past attempts | WVW-07 cleanup (or step 5) | before cleanup is implemented | DWB proposes an explicit, bounded **diagnostic retention policy** (not accidental permanent retention of every working set); owner approves; the selected cleanup is not changed silently |
| CF-6 | Spoiler preference persistence (PD-11) has no owner | FSX | any time | FSX |
| CF-7 | Home needs a member-scoped story list; recency is held in WVW-04 | WVW-04 read surface | before FSX HTTP freeze | FSX + CAM; additive read |
| CF-8 | Canonical [HTTP contract](../../../../docs/technical/platform/http-api-and-client-contracts.md) and [identities](../../../../docs/technical/platform/identities-and-access.md) still describe demolished stories SSE and staff step-up routes | canonical docs | at FSX/LWP ratification | documentation reconciliation; keep the GET-truth/SSE-hint principles |
| CF-9 | Typed creative settings (OD-2) not needed by the first form | WVW-04 | non-blocking | unchanged |
| CF-10 | Prompt-template provenance in configuration capture | WVW-04 configuration | additive, non-blocking | SCP + CAM |
| CF-11 (High) | Dev Start funding: whether a reservation stays held during the hold, whether Start needs a new financial admission and quote, how consent is expressed, how duplicate or concurrent Starts resolve | Story Play admission, Usage | before any Start contract is frozen | DUR + FSX; not left to an implementation agent |

High findings (CF-1, CF-5, CF-11) block freezing or implementing their affected contracts, **not** launching the investigations that resolve them. CF-1, CF-2, CF-4 and CF-5 should be answered before the corresponding WVW Changes are dispatched; none blocks WVW-01, WVW-02, WVW-03, WVW-05 or WVW-06.
