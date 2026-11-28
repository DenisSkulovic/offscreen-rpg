# E2 | Initial source landscape

**Reconciled source observation.** All seven listed gameplay blobs verified at main `b594e5f9028f94f40783b1957b0a982eb388de68` and E1 `94a267c74b6f6ce7c276d7c1f2420eaeca7b112a`. The [batch source map](../../../changes/open/gameplay-knowledge-refoundation/SOURCE-MAP.md) owns selected destinations. Full local graph and current dirty state are not available in this read-only session; capture before dispatch. No source behavior or runtime claim changes.

| Current product owner | Candidate blob / length in characters | Actual knowledge boundary and investigation |
| --- | --- | --- |
| `docs/product/gameplay/rules.md` | `bd8b634c9021f2748e6487a2d462faecf341f036` | Foundation, Authority split, Rule libraries and adapters, World-independent foundation, Selected D&D subset, Visible rolls and activity history, Choice breadth, Current support and limits, Executable library shape, Resumption/hidden rolls/private fact transitions. Preserve exact formulas, applicability, pins, redaction, ordered/idempotent effects and refusal. Investigate compatibility and edition/default scope, not a rulebook expansion. |
| `docs/product/gameplay/continuity.md` | `ac99dcf8c81a64c6ba2c9e08e490052d0da64827` / 15,841 | Sparse world/progressive materialization, Places/scenes/cinematic presentation, Six kinds of record, What happened/true/might happen, Space/movement/maps, People/objects/capabilities, Possessions/exchanges, Knowledge/perspective, Context/cost. Strong distinct concept boundaries; candidate extraction must migrate actual owners, preserve history and avoid duplicating Storyteller memory. |
| `docs/product/gameplay/time-and-autonomy.md` | `c4915bfa9b70c95b813e22e54983d06d9d5c723c` / 24,703 | Pace, Clock/consequences/narration, Calendars/seasons/story deadlines, Travel duration/progress, Response windows/absence, Routine execution/event escalation, Bounded plans/absence, Pause/resume, Notifications/reliability, First playable scope, Mechanical activities. Keep consent and timing fences, exact captured policy and limited evidence; investigate reader subdivision without breaking ordered timing contract. |
| `docs/product/gameplay/actions-and-commitments.md` | `1a117d2d7b9769955fa77fd89aa658623132852d` / 9,464 | Stable meanings, generic progression flow, intention to continuation, prepared local life, Storyteller-directed pace, remembered commitments, judgment/chance/possessions, inference affordability, deferred policy. Candidate action lifecycle owner; clarify relationship to rules, time and property. |
| `docs/product/gameplay/worlds-and-characters.md` | `86339d0bb5f66a497b10fb84562ad71445b5a94d` / 4,774 | Flexible settings/protagonists, sparse world three layers, starts/pinned copies, shared play target/unsettled mechanics. Preserve nonhuman forms and no universal grid/body. Check duplication of continuity identity owner. |
| `docs/product/gameplay/acceptance-scenarios.md` | `2b763cf8b19132b5adff309fb0647693eec71232` / 22,853 | Prepared Play, one-word original world, observer perspective, two-hundred-scene callback, fork during unfinished journey, Harbor and return six steps, first playable demonstration. Preserve oracle, exact selected versus illustrative/proposed meaning. No benchmark rewrite that changes success criteria silently. |
| `docs/product/gameplay/long-life-benchmark-playthroughs.md` | `141cc905081fff8d4a2d81a6d6bbb71e89a3d06d` / 21,525 | Vvardenfell work/travel/accumulation/risk; space; small/abstract; routine-to-scene; chained journey; benchmark questions. Keep comparative scenarios and evidence limits distinct from actual implementation. |

## Adjacent controlling contracts to inspect during freeze

- Product: `docs/product/README.md`, `foundations/vision.md`, `foundations/concepts.md`, `storyteller/behavior-and-quality.md` under `docs/product/`; protect accepted product nucleus. `experience/entry-and-onboarding.md` preserves no mandatory preview and captured launch; `storyteller/memory-and-continuity.md` owns Storyteller retrieval craft, not actor knowledge authority; `storyteller/profiles-and-settings.md` owns creative settings and canon invention.
- Technical: `docs/technical/engine/mechanics-and-capabilities.md`, `authority-and-transitions.md`, `chronology-and-activities.md`, `calendars-and-world-time.md`, `ticks-and-tags.md`, `selected-architecture.md`, `lifecycle-and-compatibility.md`; `docs/technical/storyteller/versioned-settings.md`, `canonical-documents-and-packages.md`, `context-selection-and-recall.md`, `context-and-memory.md`; `STATUS.md` for demonstrated reality. Current SQL state/receipt ownership remains until selected structured-document migration; no dual writer. Existing binding chronology Pace/First playable scope and Storyteller authority-limits dependencies must survive. Do not change runtime implementations for a wiki-only slice.
- Deferred product choices: current linked spatial play, character lifecourse, livelihood/economy, shared play and broader autonomy proposals remain inputs, not normative authority. Read only where needed to resolve a selected E2 question. No speculative packet or new work queue.

## Editorial specimen (proposed, illustrative; not executable trade support)

**Possessions and exchanges.** What does it mean to own something in a fictional world? Description may establish that a traveller wears a coat; when another scene must recognize the same coat or a transfer changes its holder, stable identity and accepted ownership matter. Five coins minus an accepted purchase of three leaves two, not five on a later recap. A merchant exchange must commit both sides together using supported settlement; retry cannot pay twice. If the necessary mechanic is unsupported, refuse or narrow rather than writing a convincing lie. Link to Rules / Authority split for enforcement, Actions / intention to continuation for admission, Continuity / historical boundary for later review, and Knowledge / perspective for what a character can know. In actual article composition use resolved canonical links and source-backed claims. This example is not a new schema, economy, supported mechanic, or permission.

```mermaid
flowchart LR
  A[Player intention] --> B[Storyteller proposes exchange]
  B --> C{Supported admission?}
  C -->|No| D[Refuse or narrow]
  C -->|Yes| E[Authority settles both sides once]
  E --> F[Committed holdings and history]
  F --> G[Storyteller reports outcome]
```

The visual illustrates the already selected authority split. It adds no runtime stages or transaction design. Future article links and exact heading/owner split are decided during E2 freeze, not by this specimen.
