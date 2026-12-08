# Knowledge and perspective

Play stays honest when **what is true in the world**, **what is presented to the player**, **what a given actor knows**, and **what that actor can currently bring to mind** stay distinct whenever that distinction would change a fair choice. Narrative viewpoint, knowledge and decision authority are independent: a wizard sealed in an apple does not automatically perceive what a friend sees outside, and narration must not leak futures the fiction has not earned. The broader [storytelling-form vision](../foundations/vision.md#storytelling-form-and-participation) permits multiple narrative viewpoints as a future capability, not as a relaxation of the existing milestone's disclosure limits.

**Owns:** asymmetric information, attributed belief, recall scope, and the product promise for memory cost and evidence. Record classification and chronology versus possibility live in [Continuity and consequences](continuity.md#what-happened-what-is-true-what-might-happen); Storyteller-facing retrieval craft is specified in [context selection and recall](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/context-selection-and-recall.md#storyteller-facing-memory-tools); dispatched usage accounting is in [spending and entitlements](../../technical/platform/spending-and-entitlements.md#window-accounting-and-admission).

**Explore by question:** [world truth, actor knowledge, and recall](#knowledge-and-perspective) · [rumor and private possibility](#knowledge-and-perspective) · [durable workspace and recall cost](#context-and-cost) · [what happened versus what might happen](continuity.md#what-happened-what-is-true-what-might-happen) · [memory and continuity](../storyteller/memory-and-continuity.md).

```mermaid
flowchart TB
  WT[World truth]
  AK[Actor knowledge]
  RC[Current recall]
  WT -->|admitted facts| AK
  AK -->|retrieval cues| RC
  RU[Rumor / attributed claim] -.->|records source only| AK
  PP[Private future possibility] -.->|not history| WT
```

**World truth** is what later decisions must honor—locations, committed developments, authoritative quantities, and relationships the game admits. **Actor knowledge** is what a specific character has acquired through play: witnessed events, told stories, studied texts, and conclusions the rules allow them to draw. **Current recall** is what working context and bounded retrieval can surface *now* for that character or for the narrative voice the milestone supports. A character may know something that is not presently salient; they may also fail to recall something that remains true.

Hearing a rumor records a **claim attributed to a source**; it does not establish the claim as fact. The same discipline applies to **private future possibility**—a prepared arrival, a hinted betrayal, or an unrevealed plan is not committed history until the story admits it as such (see [Six kinds of record](continuity.md#six-kinds-of-record)). Overheard gossip, speculative summaries, and model paraphrase are leads until supported provenance ties them back to admitted material.

Early shared experiences may keep one narrative view for all participants. **Separate private perspectives** and deliberate asymmetric information should not be promised until presentation and interaction for them are designed. Even under a shared view, characters must not act on facts they never acquired, and the solo milestone does not authorize **remote cutaways** that show events the player character cannot know—that limit is owned by [Places, scenes and cinematic presentation](space-and-movement.md#places-scenes-and-cinematic-presentation), not a promise about future multiple perspectives.

Long play needs durable debts, attributed stories, and recognition without perfect verbatim memory. Recent relationships and open commitments can stay warm in working context; older talk resurfaces through people, places, topics, or objects. **Missing retrieval context** is neither deletion nor proof of forgetting. Deliberately fallible memory may become a gameplay feature distinct from accidental data loss. **Missing retrieval context is neither deletion nor permission to invent facts.** Do not invent recollection when retrieval lacks supporting history.

Encountered people become rememberable once they cross into durable continuity, not merely because they stood in a crowd—see [Sparse world, three layers](worlds-and-characters.md#sparse-world-three-layers). Modest episode references suffice when later recognition could matter; no offscreen population simulation is required to justify memory.

*Normal:* the player hears at the mill that “bandits took the eastern road.” Play records an attributed rumor with its source scene; investigation or later admission may establish whether bandits were there. The wizard in the apple knows trapping and confinement from their own experience, not the friend’s view of the orchard unless something in the fiction carries that knowledge across.

*Adverse:* a recap treats the mill gossip as established world truth because it sounded confident, or narration gives the sealed wizard the friend’s sight line because it reads better—those conflate rumor with fact and collapse perspective. Another failure: the model “remembers” a name or debt with no linked passage, ledger entry, or prior admitted interaction—that fabricates actor knowledge when context was simply absent.

## Context and cost

**Durable workspace, disposable conversation.** Canonical campaign files are the durable knowledge workspace: linked world material, remembered identities, original passages, source-bounded summaries, open threads, and storyteller guidance. Model chat is disposable; later turns must navigate established material without relying on it. That expectation belongs in the memory demonstration—including a short return scene—not only a far-off long-campaign milestone.

**Exact facts, not lossy summaries alone.** Quantities, work, dice, and permissions retain an execution ledger; readable document views cannot independently change those values. A compact context may still preserve who owns the spear or what was promised at the mill. Summaries aid retrieval; they do not replace receipts or authoritative counts.

**Source-linked recall.** Returned recollection is a lead until its source identity is proved; model prose is not current canon. As history grows, retrieve and summarize relevant material instead of shipping the entire chronology on every request. The writer recalls through ordinary bounded document investigation (search, exact range reads, history and optional bounded research). Search hits are leads, not facts. The historical `ask_memory` / `read_memory` facade is no longer a required interface (owner decision 2026-12-05, [selected retrieval routes](../storyteller/memory-and-continuity.md#selected-retrieval-routes)). Lexical retrieval is not semantic retrieval; conceptual and hybrid routes remain a future horizon. This article states the product promise and evidence scope; it does not duplicate that implementation contract.

Reuse stable material when assumptions still hold. Cached or prepared generation counts toward cost even when discarded after a plan change—not only prose the player finally sees. **Window accounting and admission** for actual dispatched usage, including discarded prepared work, remains with the existing [spending and entitlements](../../technical/platform/spending-and-entitlements.md#window-accounting-and-admission) owner; this page introduces no new metering policy.

**Proof target (not observed capability).** A modest memory demonstration remains a target to prove, not a claim that play already does it: remember a person or object across several developments, apply a lasting consequence, and preserve both after restart and recap. Elaborate knowledge propagation and offscreen economies sit outside first-playable scope. Stable relationship and source-limited recall after absence or restart are part of that unproven target, without whole-history injection on every turn. STATUS, not this page, records whether that demonstration has been shown.

*Normal:* after several sessions the player returns to the mill; bounded retrieval surfaces the prior promise and who made it, with enough provenance to continue honestly. Quantities in play still match the ledger even if the visible recap is short.

*Adverse:* a cold restart drops prior facts because they lived only in chat, or a “helpful” summary silently changes coin count or rumor into fact—that breaks disposable-conversation discipline and exact-count guarantees.