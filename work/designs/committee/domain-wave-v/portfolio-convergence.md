# Wave V | Central portfolio convergence

**Standing:** central convergence record, 2026-12-05 (Europe/Vilnius). Written by Claude Code as the **central design owner of Wave V**. The owner delegated that role on 2026-12-05; it replaces the separate ChatGPT coordinator and per-design conversations. Baseline `main` `d80361bca616a88450a8b5344b42cb0a55120f38` with a clean local checkout. Inputs: the six Wave V dossiers at that revision, the coordinator's final reorientation review (owner-supplied, 2026-12-05), today's owner-direction session entries, and three owner decisions made in this session (§1).

This record settles cross-design ownership and semantics so the dossiers converge instead of each finalizing its own interpretation. **It is not a ratified E1, an independent verdict, readiness or a construction commission.** No source code, schema, migration, provider call or deployment. Canonical product and technical documents are reconciled when each E1 is ratified (§7), not here.

## 0. Summary

| # | Cross-design problem (coordinator review §6) | Resolution | Authority |
| --- | --- | --- | --- |
| 1 | Collaboration and reuse semantics | One shared vocabulary (§2 C1), owned by the new AUTHZ-D02. Each resource package enforces it in its own tables. Live public sharing. | Owner O1, O3 + central C1 |
| 2 | Historical disclosure after revocation | A story's own content stays readable to its members. Independent sources need current access on every use. | Central C2 |
| 3 | Writer change-set boundary | Story Play owns checkout mapping, selection, sealing and publication. Workspace and Collections provide primitives. | Central C4 |
| 4 | Persistent working-set ownership | Notes are versioned in the story collection; Story Play owns the desk; Workspace stays generic files. | Central C6 |
| 5 | Retrieval architecture | New RET-D01 starts from PostgreSQL full-text. It does not block the first playable slice. | Central C7 |
| 6 | Stories / Story Play ownership | Two packages, one-way `story-play → stories`. CAM-D01 keeps both. | Central C3 |
| 7 | Profile persistence and graph rules | `@offscreen/storyteller` becomes a database-owning profile domain. Its SQL-free rule is retired with it. | Central C5 |
| 8 | First durable execution model | One reference-only mission Activity for the first playable slice. Per-step durability is a later evolution. | Central C8 (needs FND defense) |
| 9 | Failed player decision repair | Explicit **Try again** with the same choice. | Owner O2 |

## 1. Owner decisions (2026-12-05, this session)

**O1 — Live public sharing.** Making a collection or Storyteller profile public works like "anyone with the link can view". Anyone may read the latest saved version, plus history from the version that was current when it went public. The owner can turn public access off at any time; turning it on again starts a new history floor. Stories that use a public resource still pin an exact version, so later edits never change a story. E1 has **no separate release/snapshot concept**. Explicit published snapshots are a backlog candidate, added only if users need them. Public access never grants editing. The UI must say plainly that public includes future edits.

**O2 — Failed turn repair: retry the same choice.** When an admitted decision ends in a known failure with nothing published, the player sees an honest failure state and an explicit **Try again**. It reruns the same admitted choice as a new attempt on the same decision. Any extra cost is visible before the player confirms. The player cannot pick a different option: the ratified consumed-choice rule stays. While an outcome is still *unknown* (it might yet publish, or expense is unresolved), Try again is unavailable until the outcome resolves. Nothing retries automatically.

**O3 — Per-document sharing later.** The first collaboration slice shares whole collections only. A one-document collection covers "share this one doc". Per-document grants are a backlog evolution. The schema keeps room for them through a nullable document scope, without implementing it.

## 2. Central decisions

These are my calls as central owner. They follow the stated vision, conventional practice, and the [owner's standing preference for industry convention](../../../../AGENTS.md#architecture-laws-owner-decision-2026-12-03). The owner can override any of them.

### C1 — One collaboration vocabulary for every shareable resource

Owned and formalized by [AUTHZ-D02](../../open/collaborative-access/README.md). This is the starting position; AUTHZ-D02 refines and defends it.

| Concept | Rule |
| --- | --- |
| Content resources | Document collection, Storyteller profile. Roles: **owner**, **editor**, **reader**, plus the **public** toggle (O1). |
| Owners | Several equal owners are allowed. At least one owner exists in every committed state, checked under the resource root lock. Both resource kinds use the same rule (this settles LIB's multi-owner vs STO's single-owner split). The first UI may show one owner. |
| Reader | May read, **use** (attach a collection to a story they can configure, or apply a profile to it) and **make an independent copy**. There are no separate use or clone permissions: restricting copies of readable text would be DRM theatre. This retires STO's read/apply/clone split and its "public read vs public reusable" release kinds. |
| Editor | Reader rights plus content edits. Cannot change sharing, ownership or public state. |
| Owner | Editor rights plus managing grants, owners and the public toggle. |
| History | Owners see the full retained history. Editors, readers and the public see history from the version that was current when their access began (their *floor*). |
| Revocation | Revoking access is terminal. Re-granting creates a new grant with a new floor and never revives an old one. |
| Current authority | Every protected use checks current access. A pin, ID, cached copy or stored grant reference never grants access by itself. |
| Story resource | Roles: **owner** (administer), **player** (may act when addressed), **reader** (later, with public story reading COP-01). A story owner cannot act for another player. E1 creates exactly one member who is both owner and player. |
| Enforcement | Each owning package enforces its policy with its own grant table, scoped queries and root lock. No generic ACL package, policy engine or RLS-only design. Extract a small shared pure helper only if real duplication appears. |
| Activation | No production sharing route goes live until AUTHZ-D02 evolves the canonical [security contract](../../../../docs/technical/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1), which currently selects owner-only access. |

### C2 — The story's own content belongs to the story

- The story's published passages, and its managed story collection (including the writer's notes kept there) are **story-owned content**. Story members keep reading them after any independent source is revoked, unpublished or deleted. That covers a reference collection, a shared profile or a public resource. The story created that content lawfully at the time, which is ordinary practice: quoting a shared document does not disappear when sharing ends.
- **Independent sources need current access on every use**: reference documents, search snippets, titles and counts. Profile Markdown is the one exception, for the exact revision a story adopted (C11). Revocation means future reads fail closed, with no fallback to the latest version or to another access path.
- Story history shows the **captured profile name** as attribution. Reading the profile text itself needs current access.
- A future fork copies story-owned content and re-resolves every independent source under current access.
- Already disclosed bytes cannot be recalled; nothing promises that they can.

This settles LIB §8.3 derived disclosure, STO §5 attribution, CAM §6 historical text, and WSP's derived-note quarantine (C6).

### C3 — Stories and Story Play are two packages

Accept the CAM-D01 [split](../../open/campaign/STORIES-DIRECTION.md#3-meaning-and-candidate-package-boundary):

- `packages/domain/stories` (`@offscreen/stories`) manages the story resource: metadata, lifecycle, membership, configuration, and personal recency at the early horizon.
- `packages/domain/story-play` (`@offscreen/story-play`) runs progression: opening, decision admission, the writer, publication, history and recovery.
- Dependencies are one-way, `story-play → stories`, with a shared story-root lock inside one native transaction.

CAM-D01 keeps both packages until construction planning; a parallel split is optional. "Story" replaces "Campaign" in product language. Dossier folders keep their names for link stability.

### C4 — Story Play owns the writer

Story Play owns all game-specific writer composition:

- the writer role and mission configuration (code-owned, reviewed Markdown)
- the opening and continuation output contract
- binding the Collections, Workspace and (later) Retrieval tools to the existing Agents harness
- sparse checkout mapping (collection, document, version and base path to a working file)
- change-set selection and sealing
- the desk (C6)
- publication into the managed story collection

There is no Writer engine package and no `ai/writers` package. Reusable working-set or checkout code is extracted only when a second real consumer appears. The earlier STO creative-mission requirements (missions, structured output, research, drafts, range reads, cross-document body recall) **transfer to CAM-D01** as consumer requirements, and the retrieval parts go to RET-D01. Story Play's Node-side activities bind narrow function ports into the agent definition.

### C5 — Storyteller is the profile domain

`packages/domain/storyteller` owns persistent profiles. Use STO's option C: a profile-owned root plus immutable revisions over existing Text Versioning, not a singleton collection. Profiles get their own grants table under C1 and no releases (O1).

Built-in profiles are platform-owned public profiles, published by an explicit custodial operation. They are never seeded at startup or at story creation.

The SQL-free closure rule on `@offscreen/storyteller` (in `scripts/repo-tools/module-graph.mjs` and `eslint.config.mjs`) protected the retired creative-executor role. The profile construction Change removes it from that package. Workflow-safe and browser-safe isolation still apply where they matter: Story Play's workflow entry, and any `./schemas` subpath. Profile management makes zero model calls.

### C6 — Writer memory is versioned with each publication; Story Play owns the desk; Workspace stays generic files

*Refined twice on 2026-12-05: first by the [CAM E1](../../open/campaign/E1-FIRST-PLAYABLE.md), then by [independent review 01](first-playable-review-01.md) M8. The original text placed notes in a per-story Workspace.*

- **Retained notes** are one private Markdown document per story: an immutable Text Versioning revision referenced from every publication row (`notes_ref`). History and forks reconstruct them exactly. They are story-owned content (C2), never shown to players, and never published implicitly.
- **Passages** are likewise immutable text revisions referenced from their publication. The **managed story collection is not in the first playable**. When document browsing, reference attachments or forks need it, Document Collections backfills versions that point at the same revisions.
- **Task work:** Workspace ([revised E1](../../open/workspace/E1-REVISED.md)) arrives with the tool-using writer W2, as one bounded Workspace per attempt. Only exactly selected bytes are sealed.
- **Desk inventory:** open references, bookmarks, recency, deterministic eviction. Owned by Story Play; a later evolution.

### C7 — Retrieval is its own investigation

[RET-D01](../../open/retrieval/README.md) is launched (prepared):

- It starts from the PostgreSQL full-text baseline. It assumes no vector database, embedding provider, graph database or retrieval framework.
- The index is derived; authority stays with the source owner.
- Results are filtered by current authorization before any title, snippet, count or ranking is visible.
- RET-D01 chooses placement: a module inside `document-collections` or `packages/platform/retrieval`.

**The first playable slice does not wait for it:** a story's own collection is small enough for bounded list and range reads. RET-D01's first evolution should land before stories can attach large reference collections (STR-07).

### C8 — First durable execution: one reference-only mission Activity

Accept FND [option C](../../open/foundation-integration/E1-DRAFT.md#sto-f03-keep-private-payloads-out-of-temporal-history) for the first playable slice:

- The Workflow carries references only.
- One effectful mission Activity runs as a single attempt.
- If an in-flight attempt is lost, recovery reads back Usage, Workspace and the sealed result, and never regenerates.

If nothing sealed survives, the operation ends failed once expense is reconciled, and the player gets O2's **Try again**. Wave IV's per-step durable hosting (option-4) stays the target evolution, for when long multi-step missions make losing in-flight work costly. This deviates from a ratified Wave IV target, so it needs FND independent defense before construction.

### C9 — Product Library and Product Experience are not launched yet

The product Library covers discovery, catalogue, import, curation and reuse; Product Experience covers Home, Stories, Details, Play, Library and Storyteller UX. Both are recorded as [backlog candidates](../../backlog/README.md#wave-v-product-evolution-candidates) with activation conditions.

The first slices expose the user's own collections and profiles through ordinary package operations; no `domain/library` pass-through package. Product Experience may start at low resolution before the backend is ratified, to check that we are building the right backend. That is an owner launch decision.

### C10 — Smaller settled points

- **Recency:** personal `last_played_at` on the story membership is accepted for the early horizon (HOM-01). It is not required for the first playable slice.
- **Prepared starts:** the `content-packages` owner is unchanged. Creating a story from a prepared start comes later (STR-01 POC uses a prompt).
- **Managed story collection:** created atomically with the story. Ordinary sharing routes are disabled on it. It holds the manuscript (one document per published passage, per CAM §6) and approved knowledge documents. Player-visible versus writer-private documents inside it follow the managed projection that CAM-D01 and LIB-D01 settle together.
- **Lock order** (all writers, one rule): finance (when applicable) → story root → story member/configuration → profile roots → collection roots in UUID order → Story Play operation/publication → workspace roots. A finance lock is never acquired while a domain lock is held. The [ownership map](../../open/game-domain-decomposition/OWNERSHIP-MAP.md#transactions-and-lock-order) owns this rule.
- **The 24,000 UTF-16 Story Prompt**, exact history, one admitted decision per boundary, no implicit reroll or charge, and every C01/H01/H02, AUTHZ-M01/M02, OBJ/DOC and Usage gate remain binding.

### C11 — An adopted profile revision stays usable by the story

*Added after the owner was asked; working default, which the owner may override. **Scoped by review 01 M7:** in E1 it applies only to platform-owned built-in profiles, which are public anyway, so it changes no ratified rule. Extending it to user profiles is a **proposed amendment to AUTHZ-D01**, carried by AUTHZ-D02 for owner ratification.* When a story adopts an exact Storyteller profile revision (with access checked at that moment), that story may keep using **that exact revision** even if the profile is later unshared or made private. The profile owner can still stop new adoptions, later revisions and copies; a platform takedown still blocks use. Reason: a few kilobytes of persona text should not strand other people's stories mid-play. Collections keep the stricter rule from C2, because reference knowledge is larger and owners revoke it with clearer intent.

## 3. Revised portfolio

| Design | Folder | Candidate package(s) | Status after this record | Next milestone |
| --- | --- | --- | --- | --- |
| LIB-D01 **Document Collections** | [library/](../../open/library/README.md) | `platform/document-collections` | Retargeted; apply O1, O3 and C1 | Bounded E1 candidate: managed mode for the first slice, collection-level sharing with live public |
| WSP-D01 **Workspace** | [workspace/](../../open/workspace/README.md) | `platform/workspace` | Revised E1 stands; desk policy goes to Story Play (C6) | Native specimen, then E1 defense |
| RET-D01 **Knowledge Retrieval** | [retrieval/](../../open/retrieval/README.md) | decided by RET | **New**, prepared | Investigation E1: lexical baseline and evaluation set |
| STO-D01 **Storyteller Profiles** | [storyteller/](../../open/storyteller/README.md) | `domain/storyteller` | Reoriented; apply C1, O1 and C5 | Bounded profile E1: built-ins and custom profiles, collaboration per C1 |
| CAM-D01 **Stories and Story Play** | [campaign/](../../open/campaign/README.md) | `domain/stories`, `domain/story-play` | Reoriented; owns the writer (C4) and desk (C6) | First-playable E1 candidate |
| DOM-D01 **Domain decomposition** | [game-domain-decomposition/](../../open/game-domain-decomposition/README.md) | none | Map refreshed centrally: [OWNERSHIP-MAP](../../open/game-domain-decomposition/OWNERSHIP-MAP.md) | Map defended together with the critical-path E1s |
| FND-D01 **Foundation integration** | [foundation-integration/](../../open/foundation-integration/README.md) | existing owners | Consumer map refreshed: Story Play is the consumer | Defend C8; profile and context sizing; desk lifetime |
| AUTHZ-D02 **Collaborative resource access** | [collaborative-access/](../../open/collaborative-access/README.md) | none (evolves the canonical security contract) | **New**, prepared from C1 | Shared semantics E1, then canonical evolution before any sharing activates |

That makes eight investigations. Six continue and two are new: one is a bounded authorization evolution, not an IAM framework. No dossier is restarted; each keeps its evidence. Product Library, Product Experience and the future gameplay evolutions are [backlog](../../backlog/README.md#wave-v-product-evolution-candidates), not launched.

## 4. Convergence target: the first playable slice

One user creates a story from a prompt, using a built-in Storyteller profile. The writer opens the story; the player picks offered options, and each admitted choice publishes the next passage. History is readable, the story survives a reload, and a failed turn offers Try again.

| Owner | Needed for the first playable slice | Not needed yet |
| --- | --- | --- |
| Stories | Create, list and read; one owner+player member; built-in profile pin on the story | Configuration revisions (with the settings editor), recency, metadata editing, archive, attachments, sharing |
| Story Play | Opening, offered decisions, admission, writer (single structured step first), publication, history, recovery, Try again | Desk inventory, forks, co-op |
| Storyteller | Built-in profiles: custodial publish, exact read | Custom profiles, editing, sharing UI |
| Document Collections | **Not needed** (review M8): passages and notes are text refs on publications | Managed collection (later backfill), ordinary collections, sharing |
| Workspace | Not needed by the single-step writer (W1); task workspaces arrive with the tool-using writer (W2) | Desk inventory |
| Agents / Models / Usage / ENT | Existing foundations through FND's first-consumer seam | Streaming, per-step durability |
| Retrieval, AUTHZ-D02 | Not on the critical path | — |

The sharing work (AUTHZ-D02, LIB collaboration, STO custom profiles and sharing) and RET-D01 run **in parallel** and are not on this critical path.

## 5. Sequence

1. **This record** (central convergence): the portfolio, decisions and map are published.
2. **Dossier revisions:** each dossier applies §6 and produces a bounded E1 candidate. The critical path is CAM, FND and STO (built-ins); after review 01, LIB managed mode and WSP are off it.
3. **Parallel E1s:** AUTHZ-D02 shared semantics, RET-D01 baseline, LIB and STO collaboration.
4. **Interface convergence:** exact signatures and locks across Story Play, Stories, Collections, Workspace and FND.
5. **Independent defense** of the critical-path E1s, sized by risk. Finance, privacy, durable execution and transaction semantics get full depth; the rest gets a focused review.
6. **Owner visual briefing and ratification**, followed by canonical document reconciliation (§7).
7. **First playable construction** through the compact direct route, as product slices rather than horizontal foundation waves.

## 6. Directions per dossier

**LIB-D01 Document Collections.**
- Drop `collection_releases`. Public becomes a grant-like row (`user_id` null, public kind) with its own floor, or a public flag plus floor on the root: choose whichever gives simpler constraints. Drop document-scoped grants from E1 (O3); keep the nullable document column only if it costs nothing.
- Apply C1: readers may attach and copy.
- Keep: interval membership, version UUID compare-and-set, the UTF-16 range contract, the managed-mode manager association and the shared-transaction commit.
- The first slice is managed mode. Ordinary collaboration is a parallel E1 slice.
- Coordinate managed projection classes (player-visible vs writer-private) with CAM.

**WSP-D01 Workspace.**
- The revised E1 stands as the generic capability. Remove working-set and desk policy from scope (C6); it is Story Play's. The first consumer is the tool-using writer's task Workspace (W2), not the first playable slice.
- Keep the receipt epoch, paths, edits and lifetime design.
- Next: the native specimen, then a defense-ready E1.

**RET-D01 Knowledge Retrieval.** New; see its [README](../../open/retrieval/README.md).

**STO-D01 Storyteller Profiles.**
- Apply C1 (multi-owner, readers may use and copy, no clone permission) and O1 (no releases; public is live; built-ins are platform-owned public profiles).
- The profile-owned representation (C5) is settled.
- Hand the writer and mission requirements to CAM (C4).
- Bound E1 to profile management with zero model calls.

**CAM-D01 Stories and Story Play.**
- Adopt C2, C3, C4, C6, C8 and O2.
- Take over the writer mission requirements from STO's [E1 draft](../../open/storyteller/E1-DRAFT.md).
- Specify the Try again repair: a new attempt on the same admitted decision and operation slot, visible cost, unavailable while unknown.
- Produce the first-playable E1 candidate against §4.

**DOM-D01 Domain decomposition.**
- The refreshed [ownership map](../../open/game-domain-decomposition/OWNERSHIP-MAP.md) replaces the earlier cohesive-Campaign allocation.
- DOM keeps the map current as E1s converge, and owns the future world-state, mechanics and progression boundaries when those backlog candidates launch.
- DOM creates no runtime package.

**FND-D01 Foundation integration.**
- Refresh the consumer map: Story Play is the first consumer; Storyteller is profiles only. Account for the long-lived desk workspace, user-created profile Markdown in context sizing (full prompt + profile + mission), and story-owned content disclosure (C2).
- Defend C8 together with O2.
- Keep every financial, privacy and native gate.

**AUTHZ-D02 Collaborative resource access.** New; see its [README](../../open/collaborative-access/README.md).

## 7. Canonical reconciliation deferred to ratification

These canonical documents currently describe the older model and get updated when the matching E1 is ratified, not before:

- `docs/product/foundations/concepts.md`: Story vs Campaign, membership, participant vs character.
- `docs/product/storyteller/library-and-workbench.md`: Collections, desk and task work.
- `docs/product/storyteller/profiles-and-settings.md`: versioned profiles, sharing and adoption.
- `docs/technical/platform/security-and-trust-boundaries.md`: owner-only to collaborative (AUTHZ-D02).
- `packages/README.md`: the package map.

The [user-story register](../../open/campaign/STORIES-DIRECTION.md#2-user-journey-and-product-requirements-map) (28 IDs) moves into the product owner documents at that time. Until then, the active dossiers and this record are the current design direction.

## 8. What remains open (none blocks dossier revision)

- **Product (owner, later):** public story reading (COP-01); invitation UX; co-op funding (COP-06); moderation, content rights and account-closure lifecycle before any public activation.
- **Technical (owners named):** managed projection classes (CAM + LIB); exact desk and task workspace lifetimes and retention (CAM + WSP + FND); the C8 defense (FND); context capacity for the full prompt plus profile (FND + Agents); RET placement (RET).
