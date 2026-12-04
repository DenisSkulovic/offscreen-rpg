# Gameplay knowledge

The gameplay articles partition **selected product meaning** for what a life in the fiction may promise: who and what persist, where someone can be, what they may hold, which mechanics apply, how intentions become committed work, when time advances, what history forks, and what a character can know. Each linked page owns its rules and negatives. **This file is a map, not a second contract.** If a detail would change play admission, settlement, clocks, or evidence claims, read the owner article—not a summary here.

**Selected** statements are ratified product targets on the linked pages. **Illustrative** examples (harbor ticks, five coins, benchmark wages) show texture without universalizing. **Deferred** capabilities stay in named backlog or vision follow-ups until an owner selects them. **Observed** capability is what [STATUS](../../../STATUS.md) and the technical routes below actually demonstrate—which may lag selected meaning.

## Explore by question

Use the row that matches the question; open the linked article for the authoritative answer.

| Question | Owner |
| --- | --- |
| Which bodies, worlds, and sparse identities matter? | [Worlds and characters](worlds-and-characters.md) |
| Where is someone, how do scenes and maps relate, and what counts as an admitted move? | [Space and movement](space-and-movement.md) |
| What is held, traded, or settled without descriptive cheating? | [Possessions and exchanges](possessions-and-exchanges.md) |
| Which mechanical packages apply and how does Game Authority admit them? | [Rules](rules.md) |
| How does an offered choice become committed work, pause, or resume? | [Actions and commitments](actions-and-commitments.md) |
| When does fictional time advance, and what may run without the player present? | [Time and autonomy](time-and-autonomy.md) |
| What is history versus current truth, and how do forks inherit state? | [Continuity](continuity.md) |
| What can a character know, recall, and afford to retrieve? | [Knowledge and perspective](knowledge-and-perspective.md) |
| Which authored oracles define near-term acceptance texture? | [Acceptance scenarios](acceptance-scenarios.md) |
| Which long-life examples stress ordinary days, travel, and risk? | [Long-life benchmark playthroughs](long-life-benchmark-playthroughs.md) |

Demonstrated capability for a claim may differ from selected intent. Cross-check [STATUS](../../../STATUS.md) before treating a vignette or benchmark as proof the runtime already behaves that way.

Governing implementation detail for recall and cost lives outside product gameplay:

- [Storyteller-facing memory tools](../../technical/storyteller/context-selection-and-recall.md#storyteller-facing-memory-tools)
- [Window accounting and admission](../../technical/platform/spending-and-entitlements.md#window-accounting-and-admission)

## How the concepts fit together

Gameplay meaning is intentionally layered. **Rules** and **Actions and commitments** describe admission: what the engine may apply, refuse, or complete. **Time and autonomy** decides when admitted duration and pace may advance. **Worlds and characters**, **Space and movement**, and **Possessions and exchanges** describe durable fiction that those admissions must respect. **Continuity** classifies records and fork inheritance. **Knowledge and perspective** separates world truth, character belief, and bounded recall—including cost scope routed to the technical spending owner above.

```mermaid
flowchart TB
  subgraph admit["Admission"]
    R[Rules]
    A[Actions and commitments]
    T[Time and autonomy]
  end
  subgraph fiction["Durable fiction"]
    W[Worlds and characters]
    S[Space and movement]
    P[Possessions and exchanges]
  end
  subgraph record["Record and mind"]
    C[Continuity]
    K[Knowledge and perspective]
  end
  R --> A
  A --> T
  A --> P
  A --> S
  S --> C
  P --> C
  W --> S
  W --> P
  K --> C
  admit --> fiction
  fiction --> record
```

### Reader path | admitted exchange

A player offers to barter a counted item for another held by someone who already has durable identity in the scene.

1. **Identity and presence** — Are both parties and the goods the same entities later correctness would need? Start with [Worlds and characters](worlds-and-characters.md) (sparse promotion) and [Space and movement](space-and-movement.md) (who is present in the situated account).
2. **Admission** — Is the exchange a supported settlement path or a refusal? [Rules](rules.md) (authority split, applicable checks) and [Actions and commitments](actions-and-commitments.md) (offer versus consent, one outcome, no duplicate submission).
3. **Settlement** — Do both sides update consistently and survive retry? [Possessions and exchanges](possessions-and-exchanges.md) (authoritative quantity, worked exchange, limits).
4. **Afterward** — What record classes apply if play forks or the player returns days later? [Continuity](continuity.md) (committed history, six kinds of record).

This path names owners only. It does not restate exchange negatives—for example, that descriptive prose alone must not settle a protected transfer; that sentence lives on [Possessions and exchanges](possessions-and-exchanges.md).

### Reader path | interrupted journey

A character departs toward a named destination; a declared occurrence interrupts travel before arrival.

1. **Situated truth** — Where are they after the interruption—not silently at the goal? [Space and movement](space-and-movement.md) (interrupted journey, admitted transitions).
2. **Work in flight** — What activity was clock-enabled and what pauses? [Actions and commitments](actions-and-commitments.md) (activity history and resumption) with [Time and autonomy](time-and-autonomy.md) (travel duration and progress—no arrival by estimate alone).
3. **Mechanical admission** — If a roll or check was mid-flight, which page owns visibility and completion? [Rules](rules.md) for roll publication; actions for lifecycle events.
4. **Fork or return** — If the player forks mid-journey, what progress and obligations copy? [Continuity](continuity.md#committed-history-and-independent-forks) and the fork specimen in [Acceptance scenarios](acceptance-scenarios.md#fork-during-an-unfinished-journey).

Again, the index routes; it does not define movement formulas, map schemas, or fork storage—those remain on the owners or in technical docs.

### Using this index well and poorly

**Sound use.** An implementer asks whether a paused repair may resume after a Storyteller-directed interruption. They open [Actions and commitments](actions-and-commitments.md) and [Time and autonomy](time-and-autonomy.md), then check [Acceptance scenarios](acceptance-scenarios.md#first-solo-acceptance-walkthrough--harbor-and-return) only as an authored oracle—not as runtime proof—and [STATUS](../../../STATUS.md) for what has actually been shown.

**Poor use (treat as failure mode).** A reader copies a harbor timing table from [Acceptance scenarios](acceptance-scenarios.md) into a design doc as a universal tick rule, never opening [Time and autonomy](time-and-autonomy.md)—that turns an illustrative fixture into phantom policy. Equally poor: citing this README’s one-line summaries in a contract review as if they overrode [Rules](rules.md) or [Possessions and exchanges](possessions-and-exchanges.md). The index must not become independent authority, and no gameplay question should be answered without visiting its owner article among the ten links above.

## Scenarios and current evidence

Near-term **selected** acceptance texture is authored, not logged. [First playable target](../foundations/vision.md#first-playable-target) selects narrative-only solo play first. [Acceptance scenarios](acceptance-scenarios.md) owns the subsequent timed/mechanical solo harbor oracle, prepared-play narratives, callback and fork specimens, and later stress vignettes; shared-party rows there stay **illustrative** outside solo scope unless an owner promotes them. [Long-life benchmark playthroughs](long-life-benchmark-playthroughs.md) owns comparative atlases (work, travel, accumulation, risk): **authored examples**, not mandatory universal mechanics.

| Kind | Where | How to read it |
| --- | --- | --- |
| Subsequent timed/mechanical solo oracle | [Harbor and return](acceptance-scenarios.md#first-solo-acceptance-walkthrough--harbor-and-return) | Selected target; confirm runs in [STATUS](../../../STATUS.md) |
| Refoundation narratives | [Storyteller refoundation acceptance narratives](acceptance-scenarios.md#storyteller-refoundation-acceptance-narratives) | Product intent; not passed tests |
| Unfinished-journey fork | [Fork during an unfinished journey](acceptance-scenarios.md#fork-during-an-unfinished-journey) | Inherits admitted facts at the fork point; links [Continuity](continuity.md) |
| Accumulated life | [Long-life benchmark playthroughs](long-life-benchmark-playthroughs.md) | Fictional cadence and conditional risk; not runtime certification |

Broader product entry and the player loop sit in [Product README](../README.md). Storyteller craft boundaries sit in [Storyteller behavior and quality](../storyteller/behavior-and-quality.md). Neither replaces the ten gameplay articles linked from this hub.

When memory cost or discarded prepared generation matters to a scenario question, route accounting to [Window accounting and admission](../../technical/platform/spending-and-entitlements.md#window-accounting-and-admission) and product scope to [Knowledge and perspective — Context and cost](knowledge-and-perspective.md#context-and-cost)—not to new rules invented here.
