# DWB-D01 | Developer Story Workbench: current candidate

**Standing:** current candidate, 2026-12-06, independently defended (review C, [record](../reviews/2026-12-06-independent-review.md)); ratified by the owner 2026-12-06 at `7aa286d42` (scope: design and canon promotion and construction planning). Source facts inspected at `main` `678d3a522`. Not commissioned or implemented. The authority model (§4) applies owner direction OD-W6-3 (option A). This is an inspection surface, not a gameplay or operation authority.

**Shared contracts (linked, not restated):** [CONVERGENCE](../CONVERGENCE.md) owns the working revisions and the historical checkpoint (§3), the evidence records, capture, data classes, storage and retention (§4), the POC spoiler deferral (§6), decisions (§8) and proof (§10). Live delivery is the separate [LWP candidate](../live-writer-progress/E2-CANDIDATE.md). The owner's [historical retention direction](HISTORY-RETENTION-DIRECTION.md) is binding input.

## 1. Purpose

Make the writer's creative process legible from facts: what it encountered, changed, proposed, retained or published; what failed; where context and budget went; and what it did not inspect. The owner should understand an attempt without a database, Temporal history or provider console. Nothing here changes authoring mechanics.

- Hidden chain-of-thought is never requested, reconstructed or displayed. The surface distinguishes observed activity, an explicit plan written as an artifact (a working revision) and a provider-designated summary (only if the provider supplies one and policy permits). Raw reasoning parts do not qualify. There is no fake live thinking or inferred motivation.
- Story ownership alone grants no access (§4).

## 2. Experience

Route `/dev/stories/[storyId]`, functional rather than polished:

```text
Attempt selector (current + historical, by publication)    phase · usage · coverage · follow live
┌────────────────────┬────────────────────────────┬─────────────────────┐
│ FILES              │ SELECTED ARTIFACT          │ EXECUTION           │
│ committed edition  │ exact revision, or diff    │ steps               │
│ working            │ between any two revisions  │ tool calls with     │
│ scratch            │ or editions; served        │ inputs / results /  │
│ retained drafts    │ version; source edition    │ receipts            │
│ adopted references │ and availability           │ research children   │
└────────────────────┴────────────────────────────┴─────────────────────┘
Context (normalized input manifest) · usage/expense · selected publication changes · coverage
```

- **Attempt selector:** current and historical attempts, by publication.
- **File tree:** committed edition / working / scratch / retained drafts / adopted references. It shows created, modified, deleted, discarded and moved paths with the stable document id.
- **Exact contents** per revision, and **diffs between any two revisions or editions**, with a missing side shown as unavailable. History inspection compares the exact served revision, the candidate version and the committed edition, never "latest".
- **Execution timeline:** steps, tool calls with inputs, results and receipts, served versions, and research children as a scoped tree (task and attempt references, tools, returned findings; only known facts are counted). Admitted, reserved, completed and unknown effects are distinct, as are known non-charge and unknown provider charge. No invented zeros.
- **Model context view:** the normalized input manifest, labelled "normalized, not byte-exact wire"; profile revision, skills and artifacts actually present. Token quantities appear only when measured, with unit and source.
- **Usage and expense:** provider expense, allowance and the internal diagnostic budget stay distinct.
- **Selected publication changes:** the accepted proposal and publication selection against uncommitted changes.
- **Coverage labels:** not recorded / truncated / erased / corrupt / busy / not applicable (authored publications have no writer attempt and show zero external work and no invented trace).
- **Live follow** through the dev stream (LWP). The selection stays stable as updates arrive, and auto-follow is optional. A live preview is a separate, explicitly provisional pane, never the committed passage or a final tool result, with its own unavailable state.
- **Responsive:** tabs for files / artifact / execution on narrow screens, with the same URL selection semantics.
- **Rendering:** content is untrusted text or Markdown. It is sanitized, with no raw HTML, scripts or automatic external requests.
- **Controls:** none. The workbench is read-only (OD-W6-3): no editor, content mutation, override, Start, retry or provider replay. A held development opening is started from the ordinary Now page through the FSX `opening-start` command under play authority; the workbench links there.
- **No generic log search or raw provider access.**

The read-only document viewer is the shared presentational component of [PLIB](../product-library/E2-CANDIDATE.md). It receives an already-authorized body or range plus display metadata and owns no API, session, storage, role, cache or diff. DWB keeps authorization, audit, revision identity, range limits, working and private labels and diffs. PLIB and DWB do not import each other's feature packages, share no player/dev query cache and perform no automatic spoiler reveal (spoiler features are deferred for the POC, CONVERGENCE §6).

## 3. Reads

Dev projections are Story Play-owned and are separate DTOs, routes and query keys from the player API (no frontend filtering of a dev DTO). Caching is private and no-store, and sensitive client state is cleared on identity, designation or attempt change.

| Route                                                            | Returns                                                                        |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `GET /api/dev/stories/:id/workbench?attempt=`                    | the manifest: phase, visible revision and cursor, coverage, available sections |
| `GET /api/dev/stories/:id/attempts/:attemptId/events?after=`     | evidence rows by ordinal, paged                                                |
| `GET /api/dev/stories/:id/attempts/:attemptId/steps/:stepId`     | one step's input and output content                                            |
| `GET /api/dev/stories/:id/documents/:documentId?revision=&area=` | one exact revision                                                             |
| `GET /api/dev/stories/:id/diff?from=&to=`                        | a diff computed server-side from two exact revisions                           |
| `GET /api/dev/stories/:id/events`                                | the dev SSE stream (LWP)                                                       |

- Every attempt and document association is validated server-side. No storage key, content hash or user-supplied scope is trusted, and there is no arbitrary hash lookup.
- Lists and details are paginated and byte-bounded, and large revisions are fetched on selection. Cursors are opaque, bounded, scope-bound and carry no grant meaning.
- A denied or missing snapshot never replays a launch or modifies a story. Switching inspector tabs causes no admission and no provider call.

Where the facts come from (a missing fact is shown by its coverage label, never guessed):

| Inspection                                       | Read from                                                                                           |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Phase, attempt identity, admitted or held status | Story Play attempt and admission. Never inferred from a quiet stream                                |
| Tool name, input, result, refusal, order         | `story_play_tool_effect` and `story_play_step` (CONVERGENCE §4.1)                                   |
| Exact served revision                            | `served_observations` plus the version owner. A current file never substitutes for the served bytes |
| Intermediate and discarded revisions             | `story_play_working_revision` (CONVERGENCE §3.2). There is no separate diagnostic copy              |
| Published edition, versions, retained drafts     | publication, collection and draft rows, by exact reference                                          |
| Model and tool inputs, explicit plans, summaries | `story_play_content` (per story)                                                                    |
| Child research                                   | the child step and effect rows. An unknown child state is shown as unknown                          |
| Expense and allowance                            | authorized Usage and admission projections, with no financial authority                             |

## 4. Authority (owner direction OD-W6-3)

Context: existing `AuthGuard` only authenticates. Canonical [security and trust boundaries](../../../../../../docs/technical/platform/security-and-trust-boundaries.md) require current per-resource authorization, concealed 404 and no ordinary owner bypass. The admin product doc distinguishes aggregate, summary, sensitive (narrowly audited) and excluded-secret data ([AI engineering and investigation](../../../../../../docs/product/admin/ai-engineering-and-investigation.md)).

| Option           | Grant                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Covers                                                                                     |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **A (selected)** | Non-production only: the dev routes, the `story:{id}:dev` channel and the preview sink exist only when `OFFSCREEN_DEPLOYMENT=development-poc`. API and Worker validate configuration through the same shared schema, and each refuses to boot if `DEV_INSPECTORS` is set under any other deployment value. T0 refuses an inspection opt-in outside that deployment. A failed designation check never publishes or discloses (the same allowlist as [PLIB §2.2](../product-library/E2-CANDIDATE.md#22-story-archive-secondary-to-play)); any other value or none leaves them unregistered and uninstalled. Server config `DEV_INSPECTORS` (verified user ids, fail-closed when unset, never browser-supplied). Plus a per-story row `story_diagnostic_designation(story_id, user_id, granted_by, purpose, created_at, expires_at NULL, revoked_at)`, created only at launch, in the T0 transaction, for the creator, when an allowlisted creator opts into inspection (a constraint enforces `user_id` = the story creator and `granted_by` = that user; there is no later creation path). It expires with the story unless revoked. The designation, **the current `DEV_INSPECTORS` membership and the current `can_read`** are all re-checked on every dev read and every sensitive SSE batch | The POC loop: a developer inspects stories they create. Simple, auditable, no IAM platform |
| B (not selected) | A, plus explicit designation of an existing story by an allowlisted operator with the owner's consent                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Inspecting other people's test stories                                                     |
| C (not selected) | A persisted AUTHZ role                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Not needed for the POC; future production administration stays with its own owner          |

- **Denied:** an ordinary owner or collaborator, a same-name account, a public link, another developer's story and a stale or revoked designation. Probes receive a concealed 404 where appropriate, and denials are audited as safe metadata.
- **Grants:** a designation confers **no spend, Start, retry, publication, mutation, recovery or cancellation authority**.
- **Canon dependency:** the security canon leaves open who may export, correct or delete stored data classes and requires player-data-lifecycle reactivation before external onboarding or material personal-data processing ([security and trust boundaries](../../../../../../docs/technical/platform/security-and-trust-boundaries.md#what-this-page-does-not-grant)). OD-W6-3 is recorded there as a bounded non-production exception beside `requireStaffActor`/`requireCapability`, and story-lifetime body capture in production depends on that reactivation gate before any external onboarding.
- **Production:** no raw diagnostic access. Production retains meaningful evidence (§6), but reading it needs a future production investigator capability that is neither designed nor approved here. No impersonation, secrets or provider credentials.
- **Adopted references** are read only through the valid consuming story association at the exact pinned edition, plus the designation. There is no unrelated source browsing, and withdrawn or security-held content is not reinstated (Library owns withdrawal semantics).
- **Timing:** authorize before querying or returning protected bytes. Re-check at least every 15 s on an idle stream and before each sensitive batch. Revocation closes the stream and clears the UI. No SQL-to-network atomicity is claimed.

### 4.1 Audit granularity

`story_diagnostic_access` (actor, story, attempt, object, action, purpose, outcome, timestamp, request correlation; no body, file names or secrets) is the single audit store for development inspection. It records **a row for each sensitive detail read and for each preview batch**. Sensitive detail reads are the §3 routes that return bodies: the step detail, the document revision, the diff, and each `events?after=` page that carries bodies. The manifest and the SSE connection are audited per request; each preview batch is audited as above, by the API when it delivers the batch to the browser, so the Worker needs no audit write access. Metadata-only listings are audited per request. The store is DWB-owned; production administration audit stays with [ADM](../../../../../backlog/administration/PROPOSAL.md), with bounded rows and rate (preview batches are already capped at 5/s). The write precedes a successful disclosure. **Audit failure closes disclosure; it never fails the writer.** The audit is deliberately not reduced to a per-stream-session record: the independent review of 2026-12-06 found that reduction unauthorized, and the owner's per-batch granularity stands. This answers the question the Administration E1 draft (L211) raises against the earlier stream-session decision. The cost is at most 5 small inserts per second per developer stream in a non-production deployment.

## 5. Data

- **Intermediate revisions** come from `story_play_working_revision`, written in the same transaction as each working mutation (CONVERGENCE §3.2, §4.2). A discarded or moved scratch file remains visible there. A revision lost before it was captured is shown as not recorded, never recreated.
- **Content rows** (`story_play_content`) are per story, deduplicated within it and erased with the story, or by `eraseContent` (CONVERGENCE §3.3), which tombstones the digest so every reference reads erased; the diagnostic audit row keeps the digest only. There is no cross-story reference.
- **Capture is production behavior,** independent of a developer connecting or a story designation. Capture is distinct from audience authorization.
- A failed optional capture never causes a repeated mutation or provider call. The owner effect result stays authoritative, and the gap is shown.
- No private bodies in logs, metrics or Redis storage; Temporal payloads are encrypted operational history ([DUR §9](../durable-agent-execution/E2-CANDIDATE.md)). Hidden reasoning is never captured.
- Reads and diffs go through the Story Play decoder (CONVERGENCE §4.1). A revision is shown as one of: content; **erased** (tombstone); **corrupt** (missing or erased base, or digest mismatch; never substituted, audited as a safe-metadata outcome); or **busy** (retried through the existing path). A diff needs both sides readable; otherwise it returns "diff unavailable: erased | corrupt | busy" and the readable side stays viewable. Decode plus diff is bounded at 1 MiB per revision and 200 ms; beyond that the diff is unavailable and both revisions stay readable.

## 6. Retention

Meaningful evidence is kept for the story's lifetime, in development and production, and is erased with the story or by lawful erasure (CONVERGENCE §4.4, OD-W6-5; [owner direction](HISTORY-RETENTION-DIRECTION.md)). No number is set before measurement at the first scripted qualification. E1's 32/128/512 MiB caps and its 7/14-day body and 30/90-day metadata figures are not the policy and are not adopted. Recovery evidence, finance records, sealed publications and checkpoint-referenced revisions are never purged by any limit. Production retention grants no read access.

Capacity limits may later apply only to optional diagnostic content, with a truncation marker and no silent eviction. Illustration, not workload data: 2 MiB of distinct logical evidence per turn is about 1.95 GiB per 1,000 turns before encoding. Delta chains shrink working-revision history (STOR-INV-1 measured 4–73×), but model inputs and outputs are full zstd frames and are expected to dominate; qualification records physical bytes by content class.

## 7. Source facts

- The agents `OutcomeRecorder` is in memory and is not a stored tool trace. `ports.ts` carries the actual `StepRequest` instructions, messages and exposure, and there is no durable observer port. The typed records of CONVERGENCE §4.1 supply the chronology.
- `packages/foundation/object-storage/src/object-storage.ts` has bounded `putIfAbsent/get` with a 32 MiB object limit and strict opaque keys, and **no delete or list**. It cannot join a Usage settlement transaction. Evidence therefore lives in PostgreSQL (CONVERGENCE §4.3). The ratified growth route moves sealed chains to immutable object-storage segments behind the same reader (STOR-INV-1 §7.2). Production external payload storage remains unqualified. S3 versioned delete markers alone do not erase bytes.
- A current file plus its receipts cannot reconstruct earlier scratch or discarded bytes, so intermediate bytes are captured at the mutation boundary.
- Temporal archival is operational backup, not product authorization or a story archive. The browser never decodes History.
- Bodies are stored per story as bounded zstd delta chains (CONVERGENCE §4.1, STOR-INV-1 §7.1). The workbench reads only through the Story Play decoder and never touches the storage encoding; a diff is computed on decoded text with an ordinary maintained diff library, not a custom engine.
- The historical checkpoint (what must exist to fork or navigate a past scene) is owned by CONVERGENCE §3. Fork inherits no attempt, grant or executable choice.

## 8. Rejected alternatives

| Alternative                                                                    | Why not                                                                                                                                                                           |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Current live state only                                                        | No past scratch or diffs, so no retrospective inspection                                                                                                                          |
| Keep every whole working set                                                   | Shows only the last state, not exact intermediate revisions, and contradicts post-settlement unmount (CONVERGENCE §3.3)                                                           |
| Separate bounded diagnostic copies for designated attempts                     | A second private copy mechanism with its own caps, expiry and purge. Working revisions already hold the bytes. Dev-only, default-off capture also contradicts the owner direction |
| A standalone tracing or debugger product, or a generic event or artifact store | Duplicates accounting and recovery, and adds a platform for a read surface                                                                                                        |
| Capture contingent on a viewer being connected or a story being designated     | Loses the evidence that production forks and investigation need                                                                                                                   |
| An ownership-implied or role-based grant                                       | No ordinary owner bypass. A persisted role is beyond the POC (option C)                                                                                                           |
| A hidden-reasoning or "live thinking" pane                                     | Not observed facts                                                                                                                                                                |

## 9. Physical footprint (proposed, none exists)

```text
apps/web/app/(authenticated)/dev/stories/[storyId]/page.tsx   NEW thin route
packages/web/story-workbench/**                               NEW view state, tree, diff, timeline, detail queries
packages/web/document-viewer/**                               shared pure viewer (PLIB), no feature imports
packages/domain/story-play/src/inspection/**                  NEW owner read, projections, audit
apps/api/src/modules/dev-stories/**                           NEW thin Nest controller
```

It uses existing UI foundation primitives and adds no generic debugger package, event service, database or provider SDK.

## 10. Proof (all NOT RUN, provider-free)

- **Authorization:** an ordinary owner cannot inspect their own story without a designation. Two developers cannot inspect each other's non-designated stories. A designation revoked during a queued read or preview closes the stream. Audit unavailable fails closed for disclosure while the writer is unaffected. A stale cookie or tag, a direct detail URL, cross-contamination of caches, reference scope at the exact edition, and no raw reasoning or secret even when a fixture contains them.
- **Audit:** one row per sensitive detail read and per preview batch, bounded under load.
- **Revisions:** concurrent working mutations and served-revision capture. Working revisions A/B/C with discard, move and remove and an exact read in between. A failure at the capture boundary, and a crash after commit before optional capture, leave the receipt authoritative, with coverage shown as a gap. The selected publication is independent of scratch.
- **Retention:** post-settlement unmount with revisions surviving, and recovery data and retained drafts preserved. Measured physical bytes by content class, rows, chain depth, decode latency and `busy` rate before any limit is chosen.
- **Display:** known and unknown expense, child chronology without fake inference, and an authored publication with no invented trace. Switching tabs creates no admission and no provider call.
- **Live and browser:** reconnect and slow-subscriber proof (LWP). A browser run on the real provider-free story path.

## 11. Open gates

Owner UX refinement before freeze. Counterpart agreement (DUR record placement, AUTHZ designation and audit placement, PLIB viewer contract). Measured volumes before any limit. A production investigator capability, if ever wanted, is a separate design.

- Production body capture waits on the player-data-lifecycle reactivation gate before external onboarding (security canon).

Provenance: E1 [workbench draft](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/story-workbench/E1-DRAFT.md) and [evidence convergence round 2](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/story-workbench/E1-EVIDENCE-CONVERGENCE.md) (peer-revision anchors, the checkpoint gap analysis and the capture table).
