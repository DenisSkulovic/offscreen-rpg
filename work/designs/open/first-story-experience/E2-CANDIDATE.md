# FSX-D01 | First Story Experience: current candidate

**Standing (2026-12-06):** independently defended (review A, [record](../../committee/first-playable/reviews/2026-12-06-independent-review.md)); ratified by the owner 2026-12-06 at `7aa286d42` (scope: design and canon promotion and construction planning). Not commissioned or run. Source facts inspected at `main` `678d3a522`. Inspected source is the authentication-only web and API hosts; no story route, package or Query dependency exists today. No source, route or schema change is authorized.

**Scope:** the authenticated browser journey for the first story: screens and states, the HTTP contract the screens use, the launch-acknowledgement and session-incarnation protocols, client state, and the physical footprint. Shared contracts are linked, never restated: [lifecycle §1](../../committee/first-playable/CONVERGENCE.md#1-lifecycle-launch-foundation-opening-continuation), [command receipts and T0 §2](../../committee/first-playable/CONVERGENCE.md#2-commands-launch-identity-and-the-finance-first-transaction), [publication §3](../../committee/first-playable/CONVERGENCE.md#3-publication-and-the-historical-checkpoint), [creative settings §5](../../committee/first-playable/CONVERGENCE.md#5-creative-settings), [spoiler deferral §6](../../committee/first-playable/CONVERGENCE.md#6-developer-poc-scope-spoiler-deferral), [owner decisions §8](../../committee/first-playable/CONVERGENCE.md#8-owner-decisions), [proof §10](../../committee/first-playable/CONVERGENCE.md#10-proof-obligations-all-not-run).

Product authority: [entry and onboarding](../../../../docs/product/experience/entry-and-onboarding.md), [play and decisions](../../../../docs/product/experience/play-and-decisions.md), [return and journal](../../../../docs/product/experience/return-and-journal.md), [navigation and stories](../../../../docs/product/experience/navigation-and-stories.md), and the HOM/STR/PLY register in [STORIES-DIRECTION](../campaign/STORIES-DIRECTION.md) (lines 32–61, retained entirely). HTTP principles: [http contract](../../../../docs/technical/platform/http-api-and-client-contracts.md). Provenance of earlier drafts: [prior E1 at `a86e04ecc`](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/first-story-experience/E1-CANDIDATE.md).

## 1. Outcome

The player chooses a story, imagines a new one in a single premise, optionally adjusts the creative sensibility and references, agrees to a bounded cost in the same Begin action, sees truthful preparation and opening progress, explicitly opens the first passage, reads and chooses, revisits exact history, and can leave and recover without another story, decision or expense. Development may hold after creative initialization for inspection. Production never requires a Start click. A story may exist before it is playable; a pending launch is neither a draft nor a playable passage.

This is a functional, verbose, development-grade reader, not an admin dashboard or a visual redesign. Fiction is world-neutral: no actor, anatomy, map, clock, title wizard, profession, ruleset or required profile selection is imposed. No hidden reasoning or working-file content is disclosed through player routes.

## 2. Journey and screens

One dominant action per moment; ordinary text, forms and buttons; a flowing reader; native links for navigation. Labels are specimens, not a design-system change. There is no auto-open after publication: the launch view says "Your story is ready" and offers **Open first scene** and **Create another**. Reaching a known story through Home or a bookmark reads current truth and never restarts a launch. The launch-status route has its own job: recovery before `storyId` is known, and the explicit arrival gate after the first passage.

`/` → `/sign-in` (callback `/home`; today `/account`) → `/home` → `/stories/new` → `/stories/launches/[launchId]` → `/stories/[storyId]` (Now) → `/stories/[storyId]/history` (Journal) and `/stories/[storyId]/archive` ([PLIB](../product-library/E2-CANDIDATE.md)). `/stories` is My Stories. The developer route `/dev/stories/[storyId]` belongs to [DWB](../story-workbench/E2-CANDIDATE.md).

| Surface / route | Populated, primary action | Empty / loading / error / refusal |
| --- | --- | --- |
| Welcome `/`, `/sign-in` | A representative authored moment or currently supplied prepared experience, and Custom story. The typed prompt is preserved through OAuth. Normal OAuth returns to `/home`; a safe return path restores creation or a viewed story. | OAuth cancelled: keep the draft, retry. Identity unavailable: retry identity, never fake logout. The public demo stays authored, never fake live generation. |
| `/home` | The canonical rule ([entry and onboarding](../../../../docs/product/experience/entry-and-onboarding.md) L20): one dominant **Continue** only when the complete authorized collection has exactly one story (a story still preparing counts; Continue then lands on Now, which shows its progress); otherwise **My Stories**. There is no recency state and no derived ordering. Pending, failed or held launches appear as explicit rows only when the server projects them; a local draft or recovery pointer is separate. New story is always offered. | Skeleton, never a false empty. Verified empty with no unresolved pointer: Begin. Partial or error reads never prove a sole or empty story. No automatic entry. |
| `/stories` (My Stories) | Paged accessible list: title (server fallback "Untitled story"), optional profile name, phase hint, Open. Details navigation and the draft/recovery section are separate. | Verified empty, no matches and unavailable are three distinct states. Search, sort, filter and management remain in the STR register with their stated horizons. |
| `/stories/new` | One prompt textarea with an exact UTF-16 counter (limit 24,000); optional template (prefills editable text); optional profile (preselected server default, may be left alone); 0–4 exact reference editions; supported prepared experiences; collapsed **Customize** (§2.1); the quote with its phase split and expiry; **Begin**. When the developer capability is present: **Hold after initialization** and **Inspect**. | If no profile is chosen and the server default is unavailable, Begin explains "The default storyteller is unavailable; choose one to continue" and stays disabled until a profile is chosen; typing is never blocked. An unavailable template or reference blocks only reliance on that selection and is never silently dropped. A stale revision refresh is explicit and keeps the prompt. A pending, expired or changed quote shows the new cap; consent happens only on a fresh click. |
| `/stories/launches/[launchId]` | The exact accepted or uncertain launch: queued, initializing, foundation ready, opening, ready, held, known failure, funding hold, and **Check status**. After the first passage: **Open first scene**. | A 404 `launch_unknown`, missing or expired pointer means unknown, never "no admission"; only `launch_not_admitted` proves it (§5.1). The preserved prompt is shown for review. No automatic resend, fake percentage, narrative outcome or countdown. |
| `/stories/[storyId]` (Now) | The full exact published paragraphs; the current offered intentions, each once; the quote and consent at a choice; status and the accepted-intention receipt; explicit Journal and Archive links. Before the first passage: progress, the dev hold panel, or the failure panel. | While running, held or failed after a choice, the last authorized passage stays and no consumed offer is enabled. A fresh error or unknown state never replaces prose. Authority denial removes the private projection. **Retry** appears only when the server affirmatively offers it. |
| `/stories/[storyId]/history` (Journal) | Newest-first cursor pages of committed passages with exact source, **Load older**, **Back to Now**. | Empty before any playable passage; unavailable is not empty. Historical options are inert. The selection stays stable when a new head arrives. No fork control until an authorized checkpoint contract exists. |

The title is Stories-owned. When none exists the server derives "Untitled story"; no user title or generated title is required. The foundation is never listed in the Journal. The public Welcome, Try demo, saved drafts and the broader details and management intentions stay in the register; no source for a live demo or legacy drafts is claimed. Prepared Play is a first-class entrance: only reviewed, compatible, server-supplied experiences are rendered, never a fake template.

### 2.1 Creation form

- **Customize** shows the effective settings exactly as [creative settings](../../committee/first-playable/CONVERGENCE.md#5-creative-settings) defines them: profile defaults, explicit overrides and campaign permissions together. Switching profile replaces the profile defaults and shows the new result before saving. The surprise-frequency, risk-permission and pace controls are reserved and are not shown as working controls. The default invention preset for a custom original world is owner decision OD-W6-8a.
- **Prepared experiences** use only the customization the server supports; unsupported customization is refused, never stripped.
- **Quote:** shows the total and the initialization/opening split, with an accurate note that opening funding is checked after preparation. The figures are the maximum the launch may draw from the player's sponsored usage allowance, measured in model cost ([DUR §10](../durable-agent-execution/E2-CANDIDATE.md#10-funding-and-the-scripted-environment)), with the remaining allowance shown; never credits, balance or price. Editing any input invalidates the quote; a consent click is never carried to a new quote.
- **Developer-only controls** are visible only when the server reports the capability; visibility never grants authority.
- **Creative specimen (illustrative, no generation):** Home → New story → `The fish in my lagoon have unionized. I am a tired fisherman. Keep it funny but earnest.` Initialization reads "Establishing the story's foundations". In a dev hold: "Foundations ready. Opening has not started." In production it continues automatically. The first passage shows "Your story is ready / Open first scene". The offered intentions are entirely writer output; the UI renders every actual offered intention (1–4) and sets no universal count. The same UI serves a story with no player character.

### 2.2 Reader and accessibility

Natural page scroll, readable line length and contrast, semantic paragraphs and heading, a labelled textarea, native keyboard-accessible controls, no nested fixed-height scroll clipping; 320 px, zoom and reflow, visible focus and reduced motion per UI-D01. A screen-reader live region announces meaningful transitions, not every progress tick. On a new publication the UI offers a once-only **Read new passage** with explicit heading focus; polling or repeated same-identity data never moves focus. Journal selection and source anchor survive Now/Journal navigation where practical. Reading, navigating and checking status never generate, advance fiction, spend, select a decision or reset a deadline.

## 3. Lifecycle as seen by the browser

The launch, foundation, opening and continuation contracts are in [CONVERGENCE §1](../../committee/first-playable/CONVERGENCE.md#1-lifecycle-launch-foundation-opening-continuation). The browser-visible consequences:

- One Begin creates one launch with two sequential missions. The foundation is a durable non-playable checkpoint. In production the backend advances to the opening without the browser; GET and SSE never start anything.
- **Funding hold or expired consent after the foundation:** the story and foundation are kept. The player sees "Foundations ready, opening waiting for funding" and, when the server offers it, **Review opening cost**: fresh quote, fresh consent, then `PUT /api/stories/:id/opening-start/:operationId` for the same unique opening slot. This is exceptional recovery, not a mandatory Start and not a creative retry. Unknown funding or expense stays held with observation only.
- **Development hold:** the same `opening-start` command with a fresh quote and consent continues. No automatic start on expiry, reload or role loss.
- **Authored prepared opening:** no hold, no model call, no charge for the opening; the status read shows ready and the explicit Open first scene remains.
- **Distinct refusals:** before the launch commits (no story, no spend); after the foundation (story and foundation retained); a funded opening attempt's known failure (same-admission retry, §4.1).

## 4. HTTP contract

All paths are under `/api`. Controllers are thin Nest modules composing package operations; strict Zod 4 schemas; browser-safe schema exports only; responses are owner projections, never raw rows. Canonical lowercase UUIDs, `crypto.randomUUID()` in the browser; operation identity is never ordered by UUID. Opaque cursors are parsed strictly, never grants. GET is observational with `Cache-Control: no-store`. The Origin check and the Nest guard stay. No premise or private text in logs, URLs or errors. Every story route requires `X-Offscreen-Owner` (§6).

| Method and path | Owner | Notes |
| --- | --- | --- |
| `GET /me` | AuthN | Adds `ownerTag` (§6) |
| `GET /stories/home` | Stories | The canonical Home view: `continue` (exactly one complete story), `my-stories`, or `begin` (verified empty), plus server-projected pending, failed or held launches. No recency |
| `GET /stories?cursor=&limit=` | Stories | Member-scoped keyset list; limit ≤ 50 |
| `GET /storyteller/profiles?selectable=true` | STO | `{default, items}` with exact head revision ids and each profile's typed `creativeDefaults` |
| `GET /creative-settings/options` | Stories | Invention presets, the closed settings schema limits, and the reserved mechanics controls ([§5](../../committee/first-playable/CONVERGENCE.md#5-creative-settings)). Profile defaults come from the profiles read |
| `GET /starter/templates`, `GET /starter/experiences` | SCP | `{key, version, digest, title, summary, text?}` from reviewed release data |
| `GET /collections?usableAsStoryReference=true&cursor=` | LIB via PLIB | Exact adoptable edition; the [reference picker](../product-library/E2-CANDIDATE.md) |
| `POST /stories/launch-quotes` | Story Play + Usage | Body is the launch selection; returns `{launchId, quoteToken, phaseCaps, total, expiresAt, effectiveSelection}`. Each quote mints a new server `launchId`. No admission, no inference |
| `PUT /stories/launches/:launchId` | Story Play | `202 {launchId, storyId, statusUrl}` after the T0 commit; an identical replay returns the same receipt. The client never chooses `storyId` |
| `GET /stories/launches/:launchId` | Story Play | 200 with `LaunchView`: reads the Story Play command receipt, then `requireCurrentParticipant(read)`, then the admission and attempt state ([§2.2](../../committee/first-playable/CONVERGENCE.md#22-launch-transaction-t0)). Missing and foreign launches get an identical 404 `launch_unknown`; with the original quote token in `X-Offscreen-Quote` and past the bound, 404 `launch_not_admitted`. No mutation |
| `GET /stories/:storyId` | Play + Stories | `StoryView`: phase, head passage, offered intentions, offered actions, safe progress |
| `POST /stories/:storyId/quotes` | Story Play + Usage | `{purpose: opening \| continuation \| retry, commandKey, …exact tuple}` → quote; no effect. Needed for the opening-start, decision and retry commands |
| `PUT /stories/:storyId/decisions/:operationId` | Story Play | `{expectedPublicationId, optionOrdinal, quoteToken, consent}`; checks per [§2.3](../../committee/first-playable/CONVERGENCE.md#23-other-commands) |
| `PUT /stories/:storyId/opening-start/:operationId` | Story Play | `{expectedFoundationId, quoteToken, consent}`. Serves **both** the development hold and the production funding-hold recovery (Review opening cost, [§1.3](../../committee/first-playable/CONVERGENCE.md#13-advancing-from-foundation-to-opening)). The foundation is the head, the policy is `hold` or `opening_block` is set, and the opening slot is free |
| `PUT /stories/:storyId/retries/:operationId` | Story Play | `{expectedAttemptId, quoteToken, consent}`; only when the server offers it after a known failure ([§2.3](../../committee/first-playable/CONVERGENCE.md#23-other-commands)); never for `held` |
| `GET /stories/:storyId/operations/:operationId` | Story Play | Same-ID status for a decision, opening start or retry. With the command's quote in `X-Offscreen-Quote` it can also prove non-admission (§5.1) |
| `GET /stories/:storyId/publications?cursor=` and `/publications/:sequence` | Story Play | The Journal and an exact historical publication (screen `/stories/[storyId]/history/[sequence]`); chronological by sequence, newest-first paging; the foundation is never presented as a passage |
| `GET /stories/:storyId/archive…` | Story Play (PLIB) | Archive and document history ([PLIB](../product-library/E2-CANDIDATE.md)); no spoiler parameter |
| `GET /stories/:storyId/events` | LWP | Player SSE hints; `?owner=` carries the tag |
| `/dev/stories/:storyId/…` | DWB | [DWB](../story-workbench/E2-CANDIDATE.md) |

**Consent at a choice.** Choosing an intention is the consent: the choice control shows the maximum it may draw from the sponsored allowance, and the click sends that quote. There is no second confirmation dialog. The opening after a launch needs no further consent unless funding was held ([shared contracts §1.3](../../committee/first-playable/CONVERGENCE.md#13-advancing-from-foundation-to-opening)).

**Selection.** `selection` is a discriminated union:
- `{kind:'custom', premise, profilePin?:{profileId,revisionId}, templatePin?:{key,version,digest}, references:[{collectionId,edition}]}`;
- `{kind:'prepared', experiencePin:{key,version,digest}, supportedCustomization?}`.

The UI normally sends the displayed default pin even when untouched; an omitted pin means the server default, resolved and pinned once in the quote and never looked up again after. A template copies its text into the textarea, and provenance is independent of text equality. References are 0–4 distinct collections at exact editions, with a server-derived alias. The client never supplies payer, member, grant or alias. The premise is 24,000 UTF-16 units, non-blank, well-formed scalar Unicode including NUL; the client counter uses `.length`. `openingPolicy` is `continue`, or `hold` when guarded by developer designation ([DWB](../story-workbench/E2-CANDIDATE.md)).

**Read DTOs (field names are candidates).**

```text
StorySummary = { storyId, title /* server fallback "Untitled story" */, profileName|null, phase, firstPublished, canRead, canPlay }
LaunchView   = { launchId, storyId|null, phase, foundationReady, firstPublicationId|null, updatedAt,
                 actions:{checkStatus, openFirstScene?, reviewOpeningCost?, retry?}, safeProgress?, safeFailureCode? }
StoryView    = { storyId, title, version, phase,
                 publication: null | {id, sequence, passageOrdinal, paragraphs:[{id,text}], offeredIntentions:[{ordinal,label}]},
                 activeOperation: null | {operationId, admissionId, attemptId, state, acceptedOptionLabel?},
                 actions:{choose?, reviewOpeningCost?, retry?}, progress? }
```

`version` is an owner-generated consistent view revision, not a client counter or event timestamp; the same publication with changed actions or attempt state is a new version. Offered actions derive from current server eligibility, never from phase alone and never from the client. The snapshot is coherent (one transaction or captured immutable references); bytes read outside SQL are rechecked against current authority, and a missing source fails closed. Never in a player DTO: private intent, other users' prompts, tool ids, receipts, token details, scratch or plan paths, raw references, provider diagnostics.

### 4.1 Status and errors

Errors are stable sanitized `{code, ...bounded safe fields}`; never raw SDK, SQL, input or private metadata. Status alone is not proof of no effect unless the owner guarantees a pre-admission refusal. A command replay checks authority, the exact tuple and the original receipt before any mutable quote or base freshness; the same key with a different intent is a 409.

| HTTP | Meaning and UI action |
| --- | --- |
| 200, 204 | An authorized read or committed result. A quote 200 is not an admission. |
| 202 | The launch or command was acknowledged on its PUT, including an identical replay; stable receipt. Never "published". Status GETs answer 200. |
| 400, 413, 415, 422 | Malformed schema, UUID or Unicode; body bound; media type; known semantic validation (`premise_too_long`, `too_many_references`, unsupported customization, a conflicting typed setting). Definitive no-effect only when the owner guarantees a pre-admission refusal. Preserve the draft. |
| 401 | Session invalid. Hide old private data and offer Reload, which leads to sign-in; then re-read the same operation under the same verified user; never resend under a new session. |
| 402 | Insufficient allowance, no admission and no slot consumed. |
| 403 | A valid actor but a disallowed action, Origin or developer capability; concealed as 404 first when it would leak a resource. |
| 404 `not_available`, `launch_unknown` | Missing or unauthorized, with an identical body; never proof of non-admission. Only `launch_not_admitted` and `command_not_admitted` (§5.1) prove it. A known viewed story that loses access hides its data; an unresolved command keeps its pointer and offers Check status. |
| 409 | `operation_conflict`, `selection_stale`, `decision_superseded`, `not_initialized`, `quote_expired`, `retry_not_eligible`, `web_owner_changed`; distinguished by code. No auto-replay, no new id. |
| 428 | The expected browser incarnation is missing (`web_owner_required`); bootstrap again, never auto-admit the old click. |
| 429 | Bounded read or admission overload; honor Retry-After for reads only. No automatic mutation retry. |
| 503, transport loss, malformed success | Unavailable or unknown; possibly pre-effect, possibly committed. Never infer a known failure. Check the same identity once. Keep prior authorized state only while authority is not refused. |

Retry is a fresh, explicitly authorized operation on the same consumed admission and the expected prior attempt, never a replay of the choice or launch. Phase `failed_known` alone is not enough; the server offers Retry only after every [DUR](../durable-agent-execution/E2-CANDIDATE.md) clearance predicate holds. Permanent abandonment is a CAM owner decision, not a "Try again" button.

### 4.2 Request body bound

A legal 24,000-unit premise needs at most 6 JSON-escaped bytes per UTF-16 unit (`\uXXXX`; an astral pair is 12 bytes per 2 units). Worst case for the launch and quote body:

| Part | Bytes |
| --- | ---: |
| premise 24,000 × 6 + quotes | 144,002 |
| settings free text (1,000 + 4 × 500 units) × 6 | 18,000 |
| settings tags (14 × 40 units) × 6 | 3,360 |
| settings structure, invention, recipe | ≤ 1,200 |
| pins, 4 references, policy, inspection request | ≤ 1,100 |
| quote token, consent, envelope keys | ≤ 1,300 |
| **Maximum valid body** | **≈ 168,962** |

- **Route limit 256 KiB**, on exactly `POST /api/stories/launch-quotes` and `PUT /api/stories/launches/:launchId`: `express.json({limit:'256kb', strict:true, inflate:false, type:'application/json'})`, registered before the global 64 KiB parser (`apps/api/src/bootstrap/configure-http.ts:47`; `bodyParser:false` at `apps/api/src/app.ts:46`). body-parser skips an already parsed body. `inflate:false` refuses compressed bodies.
- Traefik sets no body limit and its 60 s read timeout suffices. Other API limits are not raised and nothing is truncated.
- **Request content:** the client sends only explicit overrides and campaign choices, never the effective settings or `locks`. Every string in the schema is bounded (shared contracts §5.1), so the table is the complete worst case.
- **Precedence:** the route parser runs after a cheap middleware that answers 401 when no session cookie is present, so an anonymous caller never causes a large parse. With a cookie, an oversize body gets 413 before full session validation; this is accepted because the cookie precheck, Origin check and existing rate limits bound it, and it is recorded as a deviation from strict 401-before-work.
- **Test:** build the maximal valid body (24,000 × `\u0000`, every settings field at its bound) and assert it parses. One unit over any bound returns 422 from the schema, not 413. An unpaired surrogate is refused before any effect.
- The configuration and receipt intent are stored as escaped canonical JSON text, so a NUL-bearing premise round-trips losslessly ([§2.1](../../committee/first-playable/CONVERGENCE.md#21-command-receipts)).

## 5. Client state and recovery

| Fact | Authority | Client lifetime |
| --- | --- | --- |
| Unsent premise, template, selection | local form state | Scoped, bounded `sessionStorage` convenience; never in a query string or telemetry. A pre-auth draft is separate from the account-private record. |
| Quote, consent, command identity | Usage/DUR plus an explicit click; browser-generated UUID | The displayed quote with expiry; the frozen submitted tuple and pointer are written **before** the fetch. If storage is unavailable, fail closed before any paid command and explain. |
| Story metadata | Stories | Server-component props or Query cache; never a separate mutable store. |
| Admission, attempt, phase, publication, actions | Story Play | GET truth. No optimistic publication, choice or fee. |
| Progress hint | LWP | Bounded; discarded on gap, reconnect or scope mismatch, then refetch. No preview in the player. |
| Journal selection, focus, scroll, dialogs | React local state or URL ids | Exact identity; never a copy of remote data. |

### 5.1 Lost-acknowledgement protocol

- Before sending, take the operation id (the server-minted `launchId` from the launch quote; a browser `crypto.randomUUID()` for decisions, opening start and retry) and persist the pointer `{kind, operationId, storyId?, initiatingUserId, createdAt, localDraftRef}` with the frozen selection, consent and quote token in the scoped `sessionStorage`. The session token and owner tag are never at rest. The pointer covers only the window before the outcome is known: a committed launch is recovered from Home's server projection (the durable path, any tab or device), and an uncommitted one can be proven absent once its quote expires ([shared contracts §2.2](../../committee/first-playable/CONVERGENCE.md#22-launch-transaction-t0)). There is at most one unresolved launch pointer per tab; it is never overwritten by a new submission and is cleared only by a receipt, an owner-guaranteed pre-admission refusal or `launch_not_admitted`. Closing the tab loses only the local draft copy, never an admitted launch.
- Guard the click with a synchronous in-flight ref; React pending state alone is not enough. No automatic retry, no offline queue, no persisted mutations, no background sync.
- On 202, route to launch status with the known identity. On a lost response, timeout or malformed success, perform **exactly one** status GET for the same id (Query `retry:false`, no focus or interval refetch), then show **Check status**. Never resend, mint a new id, or suggest pressing Begin again. A 404, transport error or expired pointer never implies zero admission.
- Only an owner-guaranteed pre-admission refusal or `launch_not_admitted` lets the player start a new, freshly quoted and consented launch. Before that, **Check status** shows when certainty arrives (`certainAfter`, the quote expiry, at most `STORY_QUOTE_TTL`); the prompt stays for review and Begin stays disabled. That bounded wait is the exit: no unknown is ever resubmitted. If the pointer or token is lost (tab closed, new session), absence cannot be proven; Home's server projection then shows any committed launch, and the player may begin a new, freshly consented launch from Home. That is a new launch, not a resubmission: if the lost one also commits within its quote lifetime, the player has two stories, under the existing rule that two deliberately consented launches are two stories. Home shows both.
- Decisions, opening start and retry use the equivalent same-command receipt GET, then the story GET. **Check status** sends the stored quote: with no receipt and the quote expired by the database clock, the server takes the command-key lock and answers `command_not_admitted` when there is still no receipt, the same proof as for a launch; any other answer leaves the command unknown. A story that has moved past the command's expected boundary also releases it, after one more receipt read issued once the move was seen. The proof speaks of the stored quote: this client never quotes a command key twice. A stale choice refreshes the snapshot and never executes a historical option. Navigation is always allowed while admitted work runs; the server work is never cancelled by unmounting. Home lists actual pending, held and ready resources regardless of any pointer.
- A stored pointer is parsed with a schema. One that cannot be read or parsed is not evidence of non-admission: it is never removed or overwritten, paid controls stay disabled, and the player is told. A corrupted record may require leaving the tab; there is no recovery tool for it. A failed removal keeps the pointer.
- Immediately before the pointer is written, a command stops when its session scope has ended, its story has been refused, or the tab already holds a pointer. A refusal of one request, including 409 `web_owner_changed`, proves only that this request was not admitted: the pointer stays until an authoritative answer.
- A new session of the same user re-authenticates and re-reads the same operation; it never reuses the old tag and never resubmits.
- Two tabs cannot duplicate one command: the command-key lock and the receipt make the same id idempotent; the quote token is only bound to that id. Two deliberately consented launches are two stories.

### 5.2 Mainstream UI integration

- Next 16 App Router **Server Components** perform the initial authenticated reads through server-only package loaders exported from each web package's `./server` subpath (marked `server-only`), using the existing `requireUser` session check and the internal API URL. No generic HTTP or cache framework. Client leaves exist only for the form, choice, progress and paged selection.
- **TanStack Query v5** (added to the catalog; not installed today) only where live or paged refetch exists. One `QueryClient` per `ownerTag` (§6); `queryOptions` keys include the tag, story, operation, publication and filters; consume the `AbortSignal`; plain SSR props for static reads, hydrated into one cache where a live view owns the data.
- Reads: `staleTime` 30 s; active admitted progress polls every 2 s in the foreground only as the fallback when SSE is absent or failed, stopping when terminal, hidden, offline or denied, with bounded backoff (2→5→10 s). SSE is a hint that invalidates an authorized GET; one player stream per viewed story. A safe GET gets at most one transient retry, never on 4xx or malformed responses. Mutations: `retry:false`, no offline queue, no optimistic paid, admitted or published state.
- Stale quote responses are ignored (keyed by the exact current selection and request). An older snapshot never replaces a newer one; the same publication keeps its exact passage and current eligible action. Authority refusal overrides cached content.
- A resource-level 404 refusal replaces the story entry with a refusal, removes its history entries (which cancels their reads) and retains a bare refusal marker for the life of the cache. While marked, a server-rendered snapshot is not used as initial data; a fresh successful GET clears the marker. Ordering is Query's own cancellation: a `queryFn` calls `signal.throwIfAborted()` before any side effect. Story content keeps the normal cache lifetime.
- `loading.tsx`, `error.tsx` and `not-found.tsx` serve the host boundary; expected 401, 404, 503 and 409 are handled in the feature, never as a fake empty.
- SSE uses the native same-origin `EventSource` with the non-credential owner tag. The first named `ready` event on every connect carries the protocol, the admitted tag, the tier and the story scope; the client accepts nothing until it matches, and a wrong or missing `ready` closes and falls back to a guarded GET. A transport `error` alone is not a 401, 404 or owner mismatch: mark the connection unavailable, clear any preview, revalidate through GET, and keep the last authorized prose with progress marked stale. The server enforces authority before any data; the client check is not disclosure control. LWP owns the handshake details.

## 6. Session incarnation (H3, G06, CF-8)

- **AuthN:** `resolveSession` already holds the native `session.session.id` (`packages/platform/authn/src/session.ts:36–37`) before projecting it away. It returns `ownerTag = "v1.player." + hex(HMAC-SHA-256(key, "v1|player|" + userId + "|" + sessionId))`, the key derived from `BETTER_AUTH_SECRET` by HKDF with label `offscreen.owner-tag.v1` ([identities](../../../../docs/technical/platform/identities-and-access.md#session-incarnation-tag-selected-not-implemented)). The tag is stable across same-session renewal (`updateAge` of one day keeps the id) and changes on re-login. `currentUserSchema` gains `ownerTag`.
- **API:** a guard on story routes requires `X-Offscreen-Owner`. Missing → 428 `web_owner_required`; malformed or duplicate → 400; unequal → 409 `web_owner_changed`; the check runs before any effect and reuses the verified actor. SSE takes `?owner=` (non-credential, redacted in logs). This implements the canonical contract on plain `/api` paths.
- **Web:** the request-cached `requireUser` returns the user and tag, so the layout and page share one `/me` read per request. The authenticated layout mounts one `OwnerScope`, which owns the `QueryClient` and keeps the tag it was created with: Next does not re-render a layout on soft navigation. Every authenticated page wraps its screen in `PageIdentity` with the tag it was rendered for. A different tag drops the old private interface and reloads the document; a new document carries one identity, so this cannot loop. A server refusal of the session (401 or 409 `web_owner_changed`) cancels in-flight reads, clears the cache, aborts the scope signal that every mutation checks before a further effect, and shows "Your session needs refreshing. Reload to continue securely." with a Reload button. Nothing reloads or replays automatically after a server refusal. The tag lives only in memory. A userId-only cache is wrong because same-user re-login, an old tab and a different account's cookie race.
- **CF-8 canon reconciliation (central):** remove the demolished `/api/web/v1` alias map, staff enter/exit and step-up, the stories `/updates` SSE and the "generic dispatcher" text (http L3, L5, L23–39, L108–126, L247–309; identities L26, L40–44). Keep tag derivation, 428/409, error precedence, GET truth with SSE hints, and the operation-UUID principles.
- UI-D01 G06 stays held; this design does not activate it. The Origin check and resource authorization remain independent. This is a new finding, not a claim that today's authentication-only host is defective.

## 7. Physical footprint (proposed, after commission)

```text
apps/web/app/(authenticated)/layout.tsx                              NEW   requireUser + ownerTag bootstrap
apps/web/app/(authenticated)/home/page.tsx, loading.tsx              NEW
apps/web/app/(authenticated)/stories/page.tsx, new/page.tsx          NEW
apps/web/app/(authenticated)/stories/launches/[launchId]/page.tsx    NEW
apps/web/app/(authenticated)/stories/[storyId]/{page,history,archive}/page.tsx  NEW (archive: PLIB)
packages/web/stories/       Home, list, create, launch status        NEW   @offscreen/stories-web
packages/web/story-play/    Now, Journal, progress, choice           NEW   @offscreen/story-play-web
apps/api/src/modules/{stories,story-play}/                           NEW   controllers, DTO mappers, app.module composition only
apps/api/src/bootstrap/configure-http.ts                             MOD   route-specific 256 KiB parser (§4.2)
packages/platform/authn/src/{session,schemas}.ts                     MOD   ownerTag
packages/web/authn/src/components/sign-in-button.tsx                 MOD   callbackURL /home
pnpm-workspace.yaml                                                  MOD   catalog: @tanstack/react-query
```

The two web packages track backend capability ownership, do not import each other, and are composed by app pages through public exports (including the PLIB picker and viewer). No empty package before its first real screen; shared primitives stay in the design system. No app SQL, no Next route handlers or server actions as a second backend. The sign-in return path is an allowlist of known same-origin routes and UUID shapes (no scheme, protocol-relative, backslash or encoded bypass; no secret or premise in the URL). Rough size, an estimate and not a packet: 8–12 route and host files, 20–35 source, test and config files across the two web packages, 8–12 files in two thin Nest modules; backend owner changes are counted separately. `/account` stays.

## 8. Decisions and open gates

- **Home** follows the canonical rule and needs no decision. FSX's earlier proposal of a member-owned `last_played_at` (set on an explicit enter-play or an accepted choice, Continue ordered by it) is recorded **only as a possible later product amendment that has not been selected**; selecting it would amend the canonical Home rule and add a Stories column and command.
- **D-6:** profile selection is optional. **Spoilers:** no UI in the POC.
- **Invention default:** `open-world` for original custom worlds, visible and preselected (owner direction OD-W6-8a).
- **Gates:** browser proof (§10); Usage review of the T0 composition; the guarded-route activation (G06).

## 9. Rejected alternatives and lasting lessons

- **Two missions under one launch, not one admission with two sub-steps or one combined publication.** A single admission overloads the one-publication-per-admission, exact-seal, retry and base contracts, and DUR's per-publication financial clearance closes an operation to new effects, so one open envelope cannot span two publications. A combined publication would remove the visible foundation and make a deliberate development hold and recovery impossible without provisional quasi-canon.
- **Not guaranteeing both stages' funds at Begin.** It would need a linked-reservation exception in Usage and native revocation proof; none is adopted. The design reserves initialization only, checks combined affordability at Begin, and never claims both are locked.
- **No client Redux, Zustand or XState, no custom event bus, no Next route handler or server action as a backend, no browser Temporal or database calls, and the Query cache is never truth.** Query is justified only for real refetch, pagination and mutation, and is not installed for static reads. Plain polling alone could serve first progress but cannot remove LWP's stream requirements.
- **Redis locks, client dedupe and Workflow ids do not replace SQL uniqueness** for durable admission.
- **A userId-only cache** (§6) and **session-token storage** are rejected.
- **A single merged web or API package** was compared and rejected: creation/list and play have separate lifetimes. Revisit only if a real screen needs one inseparable feature.
- **Persisted or session-local spoiler preferences** are out of the POC ([§6](../../committee/first-playable/CONVERGENCE.md#6-developer-poc-scope-spoiler-deferral)).

## 10. Proof cases (all NOT RUN)

| Discriminator | Required result |
| --- | --- |
| Prompt `BAH`; 24,000 units with NUL and non-BMP; the maximal escaped body; overlimit; unpaired surrogate | Exact round-trip through selection, capture and canonical text; the maximal body parses; invalid input is refused before T0; no truncation; unsupported prepared customization refuses |
| Anonymous draft → OAuth cancel and success, expired session, backend 503, external return URL | Draft preserved; allowlisted return routes only; unavailable is not logout; no cross-account leakage |
| Home: verified empty, partial, error; exactly one story; several stories | Continue only for exactly one; otherwise My Stories; no fabricated sole, empty or recency; no GET effects |
| Quote changes mid-flight, double click, stale or expired quote, insufficient funds | The frozen displayed cap; stale ignored; an affirmative refusal consumes no slot and no spend; no auto-retry or carried consent |
| Two SQL connections, duplicate launch; conflicting key; failure after owner writes; lost commit acknowledgement | One receipt, story, collection, member, configuration, admission and reservation; exact readback only; foreign and revoked concealed |
| Crash after the foundation; production without a browser; funding hold → Review opening cost; dev hold reload and expiry; concurrent opening-start | The same foundation, one opening slot; no mandatory production Start; the hold persists; no duplicate charge; no fake first scene; a reconciler pass never admits a blocked foundation |
| Lost command PUT; Check status before and after quote expiry; admission still committing at expiry; unreadable pointer | Unknown before expiry; `command_not_admitted` afterwards only with no receipt under the key lock; a committing command returns its receipt; an unreadable record disables paid controls and is not overwritten |
| Opening known failure; valid seal with unknown outcome; retry and duplicate | The same foundation and configuration; only a known, settled failure offers retry with new consent; `held` never; no regenerated seal |
| Lost PUT that never reached the server; reload before and after `certainAfter`; tab closed mid-launch; a T0 commit delayed past `expiresAt` (held lock, slow commit) | `launch_unknown` with Begin disabled until the bound, then `launch_not_admitted` and a fresh quote; a delayed T0 makes the GET wait and then return its receipt, never `launch_not_admitted`; a committed launch appears on Home in another tab |
| Re-login, then soft navigation in a tab whose layout holds the old tag | The page's identity check drops the old interface and reloads the document before the new screen mounts; no old-tag request follows |
| Archive with `OFFSCREEN_STORY_ARCHIVE` unset; set with `OFFSCREEN_DEPLOYMENT` unset, `staging` or `production` | routes return 404; the API refuses to boot |
| Two tabs choose at the same boundary; different option; old publication | One admission; replay returns the receipt; the loser gets 409 and the old passage stays readable; no historical action |
| Same-user re-login, account A→B cookie, old tab, out-of-order response | The guard runs before any effect; scope cache cleared; no replay of the old draft or command; the old response is never shown; an old tab cannot spend or read B; a delayed A response after B scope is dropped; SSE closes on a revoked or old owner; no cross-user placeholder |
| Journal exact passage; two members; revocation; foundation listing | Stable selection and original text; the foundation never in the Journal; no workspace or adopted content; no action or fiction time |
| SSE gap, disconnect, stale events, wrong scope, revoked member | GET truth; one scoped stream; fallback polling only for admitted work; no secret or provisional text; authority cutoff; wrong protocol, old owner and redirect fail closed |
| 320 px, zoom, keyboard; long paragraphs and options; loading, empty, error, held, failed | Everything reachable once; semantic focus; no auto-scroll; no false progress or empty; route errors recoverable |
| Provider-free vertical browser run through the real API, domain and publication | No alternate auth or financial path; real creative quality is never inferred from scripted fixtures |

## 11. Source facts

| Anchor | Consequence |
| --- | --- |
| `apps/web/app/page.tsx` (welcome only); `apps/web/app/sign-in/page.tsx`; `packages/web/authn/src/components/sign-in-button.tsx` (callback `/account`) | Add the authenticated Home, creation and reader; extend the validated return destination; reuse native OAuth |
| `apps/web/src/server/session.ts`: request-cached `requireUser`, `fetchSessionUser` with cookie, no-store, 10 s timeout; 401 alone means signed out | Reuse the SSR guard; distinguish unavailable from logout; no new API in Next |
| `packages/platform/authn/src/session.ts` strips the native session id to `{actor, user}`; `schemas.ts` strict id/name/email; `apps/api/src/modules/auth/{auth.guard,identity.controller}.ts` | The cookie session exists; the incarnation tag does not (§6) |
| `apps/api/src/bootstrap/configure-http.ts`: exact Origin on unsafe `/api` methods, no-store, global 64 KiB JSON parser; Nest 12.0.3, Express 5.2.1, Next 16.3.5, React 19.3.0 | Extend only the two named routes (§4.2); keep Origin and the native auth mounts |
| `apps/api/src/app.module.ts`: Auth, Health, DB lifecycle; `apps/api/src/modules`: auth only; `packages/web`: authn and design-system only | No Stories route or UI and no installed Query dependency; UI-D01 G06 is held |
| `packages/commerce/usage/src/operations.ts:467–552`: `openOperation` wraps its own transaction; admission binds one task and one execution invocation id | A user quote is not Usage's physical wire quote; the tx-scoped composition is Usage-owned ([DUR](../durable-agent-execution/E2-CANDIDATE.md#5-usage-composition)) |
| `usage_operation_task_unique` (`db/tables.ts:160`) and `openOperation` replay (`operations.ts:484–492`) | A changed admission cannot renew under the old task key; a fresh attempt has its own task key |
| [WVW-04](../../../changes/archive/2026-12/other/2026-12-06--wvw-04-stories/CHANGE.md), [WVW-07](../../../changes/archive/2026-12/other/2026-12-06--wvw-07-story-play-working/CHANGE.md), [WVW-08](../../../changes/archive/2026-12/other/2026-12-06--wvw-08-writer-publication/CHANGE.md) | Planned, provider-free; amendments are tracked in [CONVERGENCE §7](https://github.com/DenisSkulovic/offscreen-rpg/blob/d793ecb60099c8fb74a271c1568c14da357dc6e7/work/designs/committee/first-playable/CONVERGENCE.md#7-proposed-wave-v-packet-amendments-not-applied) |

Standard-first references (upstream documentation, not installed-runtime proof): [Next Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components), [fetching](https://nextjs.org/docs/app/getting-started/fetching-data), [error handling](https://nextjs.org/docs/app/getting-started/error-handling); [TanStack Query v5](https://tanstack.com/query/v5), [mutations](https://tanstack.com/query/latest/docs/framework/react/guides/mutations), [retries](https://tanstack.com/query/latest/docs/framework/react/guides/query-retries); [Nest guards](https://docs.nestjs.com/guards); [PostgreSQL 18 INSERT](https://www.postgresql.org/docs/18/sql-insert.html); [WHATWG SSE](https://html.spec.whatwg.org/multipage/server-sent-events.html), which exposes no request headers or HTTP refusal status on `EventSource` errors.
