# First Playable Campaign | the big picture

**Checked:** 2026-11-29 · **Outcome target:** `main` · **Evidence baseline:** [`59c1e2cb88f7e85c714250a37c3ea8239c496c78`](https://github.com/DenisSkulovic/offscreen-rpg/commit/59c1e2cb88f7e85c714250a37c3ea8239c496c78) · **Evidence limit:** current repository registers and accepted source/native receipts, no new runtime test; parallel branch progress not assumed. [Programme scope, roadmap and proof](UNDERTAKING.md) · [demonstrated status](../../../../STATUS.md).

## Why are we doing this?

We want to sit down, start a story, choose what happens and watch a fictional world remember those choices across scenes. We have been building reliable engineering foundations; now those foundations must converge into a small real game. The existing exploratory POC is useful evidence, not the target implementation. Keep its usable UI where compatible; put the quality effort into durable game state, the Storyteller and its knowledge.

## Rough progress at kickoff

These are initial **judgment estimates of completed versus remaining engineering effort and integration risk**, including the inherited accepted foundations that serve this finish line. Not measured coverage, not packet counts, not a schedule. Uncertainty at least ±20 percentage points until the new domain contracts and native adoption are investigated.

| Major track | Complete | Remaining | Why / illustrative progress |
| --- | ---: | ---: | --- |
| Platform & durable runtime | ~70% | ~30% | `■■■■■■■■■■■■■■□□□□□□` substantial local infrastructure and native Temporal host; Worker recovery and exact consumer proof outstanding |
| API, identity & web host | ~35% | ~65% | `■■■■■■■□□□□□□□□□□□□□` Both host targets ratified; Next construction-ready, API batch readiness pending; renewed player-facing path not established |
| Versioned knowledge & Workbench | ~15% | ~85% | `■■■□□□□□□□□□□□□□□□□□` prior documents/Library evidence and selected canon; new ownership/revision implementation unselected |
| Storyteller & guarded inference | ~20% | ~80% | `■■■■□□□□□□□□□□□□□□□□` generic agent foundation and legacy tool evidence; real guarded domain mission not established |
| Campaign authority & joint play | ~10% | ~90% | `■■□□□□□□□□□□□□□□□□□□` legacy narrow authority mechanisms; narrative-only successor and end-to-end result not demonstrated |
| **Overall** | **~30%** | **~70%** | `■■■■■■□□□□□□□□□□□□□□` provisional effort/risk weighting, not gameplay completeness |

Rough weights: platform/runtime 20%, edge 15%, knowledge 20%, Storyteller/inference 20%, campaign/integration 25%. Weighted estimate ~29%, rounded to 30%; use the numeric values, bars use twenty cells (5 percentage points per cell). The game itself is not 30% proven playable. No previous estimate applies to this new outcome; old Workshop percentage was for a different programme. Reestimate after material evidence, even if the number falls.

## Where we are

| State | Human-readable outcome |
| --- | --- |
| Established, bounded | Local distributed infrastructure, observability, Temporal host and initial generic agent foundation |
| In flight | Reliable developer activation/Worker qualification, database remaining gates, renewed API and web host; E4 technical knowledge and engineering harness accepted; no new gameplay proof |
| Missing | Real versioned agent knowledge, safe model execution, minimal new campaign authority, Storyteller mission, durable game integration and player path |
| Finish line | A real authenticated campaign advances through at least five model-authored scenes (aim for ten), retaining choices and facts after reload |

```mermaid
flowchart LR
    A[Platform foundations] --> B[Knowledge + inference + campaign]
    B --> C[Storyteller + durable turns]
    C --> D[Fixture campaign]
    D --> E[Real funded scene]
    E --> F[Continuing campaign]
```

## Next cycles

Start independent investigation of document versioning, inference and campaign authority as the owner chooses. In parallel finish existing foundation commitments. Design Library/Workbench once the document boundary is emerging; design Storyteller once domain contracts become clear; integrate durable execution and the compatible player UI without waiting for unrelated polish. The [candidate Design map](UNDERTAKING.md#candidate-design-horizon) owns the flexible detailed sequence and launch links. No need to invent seven mandatory architecture reviews if a smaller settled-contract Change is sufficient.

| Milestone | At kickoff |
| --- | --- |
| M1: provider-free deterministic distributed campaign (opening + two decisions) | NOT RUN |
| M2: one guarded real Storyteller mission publishes a scene | NOT RUN; spend permission separate |
| M3: continuing real campaign, history/resume and observed continuity | NOT RUN |

**Current focus:** foundation convergence and selecting the first new bounded investigations. **Next observable milestone:** a real authenticated fixture campaign on the renewed application path, not a browser mock. **Owner decisions:** choose the next Design(s); later explicitly authorize native operations and a bounded provider spend when the applicable prerequisites are met. This overview selects no execution.

**Risks:** document/scene publication atomicity, provider-spend uncertainty and duplicate effect custody, remaining Worker/native qualification and the actual campaign-facing session/API boundary. These are reasons for rigorous targeted design, not for expanding gameplay scope. Mechanics, precise time, player-visible forks, UI redesign and public hosting are deliberately deferred.

**Maintenance:** at meaningful integration/priority checkpoints refresh this page and the [programme map](UNDERTAKING.md) from actual HEAD, accepted receipts and STATUS. Do not turn the overview into a second issue tracker or pretend to observe parallel chats automatically.
