# Return and journal

**Owns:** coming back after absence and reading a long life.

**Does not own:** staff forensic investigation, compulsory book geometry as permanent law, or a finished player **Replay** feature.

**Companions:** [concepts](../foundations/concepts.md); historical first-POC journal limits in [POC Journal: intentionally modest](#poc-journal-intentionally-modest) and the [Living Book POC record](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/research/player-experience/README.md#living-book-poc-record); client integration evidence in [Living Book POC](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/client/living-book-poc.md).

Return and journal answer two reader jobs: **catch up** after interruption without surrendering an already-valid choice, and **revisit** a continuing story without turning history into live commands. The selected eventual experience is **not** a compulsory book or a single character's diary; it is source-faithful reading, honest recap, and—where checkpoints exist—inert inspection plus an explicit fork.

## After absence

Return surfaces the **changed situation**: what is true **now**, and enough context to see how the player arrived there.

- Offer a **focused recap**, then make any **current decision** clear. The reader should not need to read every quiet interval to act.
- A recap that would require **inference** must **not** delay a decision that is **already available**. If fiction moves while the recap is prepared, label **what the recap covers** and surface **newer entries** beside it.
- A **push notification** is not proof the new passage was read. Opening the **story list** does not mark every story read.
- The chronology holds **admitted results** only. An **autonomous choice** appears there only when that decision was **specifically pre-authorized**. A prepared narration or pending event is **not yet** a committed outcome.

The recap explains how someone reached the present; **original published passages** remain the durable record.

## Reading a long life

A month of ordinary life should stay enjoyable to revisit without exploding into hundreds of equally prominent cards. So should a multi-generational saga or a story whose original cast no longer exists. Offer a **shorter narrative overview** over a **detailed chronology**. Quiet accomplishments, relationships, and routines can matter as much as dramatic danger—**significance is not a measure of violence or surprise**. The subject here is story history, not a permanent protagonist.

The **target** is focused recap plus **searchable, linked** history tied to people, places, commitments, and **original passages**. Future subject-linked retrieval may also follow institutions, factions, eras or narrative threads where admitted sources support them. Preserve published order and source identity even when a later story tells events out of fictional time order; a historical reading is not a rewind of live state. That retrieval surface is **not delivered** as a universal present API; later relevance may change what a recap emphasizes **without rewriting what happened**. A generated recap or synopsis **does not replace** saved original text. Do not discard ordinary entries because they once seemed unimportant, and do not require every mechanical update to become prose.

### Selected PX-D01 E1 Journal

Same-story Journal is a separate quiet, read-only view with newest-first loaded source entries, source-derived excerpts, exact selected original passage, adjacent loaded navigation and explicit Back to Now. Preserve selection across Now/Journal and current publication; clear on actual story/owner change or complete authorized exclusion, not an incomplete/error page. No historical scene styling inferred from current appearance; no active historic offers. Preserve existing exact checkpoint fork only where supported and authorized; renewed Journal offers an explicit Open fork link after verified success (no automatic navigation). The standalone Chamber behavior is unchanged. Checkpoint-only refusal hides checkpoint-derived facts and fork, not independently authorized chronology prose; chronology refusal hides its dependent historical reader, and story refusal hides both Now and Journal. Rich recap, search, memory, lineage and historical style are future work, not E1 delivery.

## Scene checkpoints, review and forks | long-term target

### Selected eventual experience (2026-11-19)

The **player experience must allow** the player to navigate back to **any committed scene**, inspect the actual recorded scene and its **historical state**, then fork a new independently evolving story **from that exact scene**. A scene checkpoint includes enough authoritative information to recover character **capabilities**, consequential **world facts**, **relationships**, applicable **inventory / equipment / resources**, **fictional time**, and **commitments**—**without** importing later parent-story outcomes: a fork of an earlier scene does not see the parent's later events, and a copy of the current head is **not** a historical fork. World-neutrality remains binding: a microbe's relevant facts are not a medieval adventurer's gold ledger.

**Historical reading** and **forking** are separate actions. Reading is **inert**: it does not reactivate old offers, **reroll dice**, repeat **provider charges**, or advance **live fictional time**. An **independent fork** starts only through an **explicit** player action **where supported**. Scenes **without** a checkpoint still **cannot** be forked; **quiescent** checkpoint proof and **missing-checkpoint refusal** are binding. Opening history must **never reuse the current snapshot** as if it were the past. The technical [lifecycle and compatibility](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/lifecycle-and-compatibility.md#forked-continuities) contracts own the exact conditions under which a fork is supported or **refused**.

### Narrow current proof and limits

The journal remains **source-faithful passage reading**. Opening a saved scene may load that scene's checkpoint, but it **never** reuses the live snapshot and **never** makes a historic offer commandable (query-key detail is recorded in [Living Book POC](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/client/living-book-poc.md#data-and-command-invariants)). A **quiescent** v1 checkpoint can start an independent fork. Representable v2 checkpoints can capture admitted active work and support exact historical forks under the technical lifecycle contract. Unsupported checkpoints still refuse. **Replay** of dice, provider spend, or changing live time from the journal stays **forbidden**. Source-observed and disposable-SQL evidence does not certify distributed play-forward, multi-worker, or hosted fork acceptance. This page does **not** claim the long-term target is built or proved beyond that narrow boundary, and it does not restate the field-level technical contract.

## No chapters

There are **no chapters** or chapter boundaries in the experience and **no compulsory plot** arc imposed for navigation. A continuous conversation may contain many rapid decisions; quiet life can continue without a literary transition. Internal summary segments serve **storage and retrieval only**. Vocabulary: [concepts](../foundations/concepts.md).

## Separation from staff forensics and replay product

Player **journal and return** are **not** staff forensic investigation. Proposed **Story Replay** remains **deferred and unratified**—not a finished player feature—and belongs under [player replay](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/designs/backlog/player-replay/README.md), not as a silent claim here.

## POC Journal: intentionally modest

*Evidence note—dated first-POC realization, not the full long-term journal target above.*

The first POC reuses the **existing authenticated paginated history** and **original title / paragraphs**. A minimal contents or list → **full source passage** reading path is enough. Preserve original publication sequence and passage identity: **no required** new index/search API, summarized "moments", historic art fidelity, or arbitrary past-choice forking in this slice.

The contract is honesty about reach. The current API returns **20 records newest-first** and **cannot seek a remote passage directly**, so the reader **does not pretend** to have random access or a complete multi-thousand-passage index: it offers **Load older** until seek exists, and an unimplemented deep link never masquerades as a working historical reference. A preview derived from original paragraphs stays clearly a preview; **this POC includes no AI synopsis**.

**Explicit return to Now** must remain available. Prior **reading location** should survive normal in-book navigation when practical via **source anchors**, not a renderer **physical page number**. Opening the Journal, loading older passages, or returning to the current situation must **not** consume in-game time, initiate generation, submit an action, or create new choices.

Historical limits of that slice are recorded in the [Living Book POC record](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/research/player-experience/README.md#living-book-poc-record); wire-level behavior and invariants stay in the [technical Living Book POC](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/client/living-book-poc.md). That historical POC is **not** the universal present API for every future journal capability.

### Illustrative positive (not demonstrated)

*Illustrative specimen only—not live acceptance or a guaranteed code path.*

A player returns after interruption, reads a **focused recap** that does not block an already-available choice, then opens an **earlier scene** in the journal and **explicitly forks** only when an **exact checkpoint** is supported.

### Negative

**Do not** let a recap **block** choice, leave an **old offer** active in the live interface, or let **newer parent possessions**, **duplicate provider charges**, or **current-head snapshot reuse** enter a historical fork.
