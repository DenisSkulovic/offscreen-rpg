# First Playable Campaign | the big picture

**Checked:** 2026-11-29 · **Outcome target:** `main` · **Evidence baseline:** [`0d3752621e9b5c144d44ec675c7406ce003e3827`](https://github.com/DenisSkulovic/offscreen-rpg/commit/0d3752621e9b5c144d44ec675c7406ce003e3827) · **Evidence limit:** current repository registers and accepted source/native receipts, no new runtime test; parallel branch progress not assumed. [Programme scope, roadmap and proof](UNDERTAKING.md) · [demonstrated status](../../../../STATUS.md).

## Why are we doing this?

We want to sit down, start a story, choose what happens and watch a fictional world remember those choices across scenes. We have been building reliable engineering foundations; now those foundations must converge into a small real game. The existing exploratory POC is useful evidence, not the target implementation. Keep its usable UI where compatible; put the quality effort into durable game state, the Storyteller and its knowledge.

## Rough progress

These are **judgment estimates of completed versus remaining engineering effort and integration risk**, including inherited accepted foundations. Not measured coverage, not packet counts, not a schedule. Uncertainty at least ±20 percentage points until the new domain contracts and native adoption are investigated. Rechecked after final API readiness and explicit successor mapping: keep the kickoff estimates at this coarse resolution. Planning risk is reduced, but neither host integration nor gameplay has been demonstrated; the additional candidate Designs name work already necessary for the existing finish line.

| Major track | Complete | Remaining | Why / illustrative progress |
| --- | ---: | ---: | --- |
| Platform & durable runtime | ~70% | ~30% | `■■■■■■■■■■■■■■□□□□□□` substantial local infrastructure and native Temporal host; DER planning READY, Worker recovery and exact consumer proof outstanding |
| API, identity & web host | ~35% | ~65% | `■■■■■■■□□□□□□□□□□□□□` both E1 hosts ratified and independently construction-ready; authenticated integration and durable product API delivery (D08/D09) still missing |
| Versioned knowledge & Workbench | ~15% | ~85% | `■■■□□□□□□□□□□□□□□□□□` D01 E1 ratified and independently construction-ready; Library/Workbench and actual revision realization/proof outstanding; D02 Library/Workbench selected |
| Storyteller & guarded inference | ~20% | ~80% | `■■■■□□□□□□□□□□□□□□□□` D03 architecture ratified, construction planning pending; real guarded domain mission not established |
| Campaign authority & joint play | ~10% | ~90% | `■■□□□□□□□□□□□□□□□□□□` campaign authority Design selected; narrative-only successor and end-to-end result not demonstrated |
| **Overall** | **~30%** | **~70%** | `■■■■■■□□□□□□□□□□□□□□` provisional effort/risk weighting, not gameplay completeness |

Rough weights: platform/runtime 20%, edge 15%, knowledge 20%, Storyteller/inference 20%, campaign/integration 25%. Weighted estimate ~29%, rounded to 30%; use the numeric values, bars use twenty cells (5 percentage points per cell). The game itself is not 30% proven playable. No previous estimate applies to this new outcome; old Workshop percentage was for a different programme. Reestimate after material evidence, even if the number falls.

## Where we are

| State | Human-readable outcome |
| --- | --- |
| Established, bounded | Local distributed infrastructure, observability, Temporal host and initial generic agent foundation |
| In flight | Reliable developer activation/Worker qualification, database remaining gates, API/Next E1 hosts READY for separately commissioned construction; document, inference and campaign authority investigations selected; E4 and harness accepted |
| Missing | Authenticated Next-to-Nest integration, real durable application operations, versioned agent knowledge, guarded model execution, new campaign authority, Storyteller mission and actual integrated player path |
| Finish line | A real authenticated campaign advances through at least five model-authored scenes (aim for ten), retaining choices and facts after reload |

```mermaid
flowchart LR
    A[Platform foundations] --> B[Knowledge + campaign]
    B --> C[Storyteller + durable turns]
    A --> H[API + Next E1 hosts]
    H --> I[D08 authenticated edge]
    I --> J[D09 durable API operations]
    C --> J
    C --> D[M1 browser fixture campaign]
    J --> D
    D --> E[M2 guarded real scene]
    E --> F[M3 continuing campaign]
```

**Do not confuse an intermediate foundation with the finished product.** API E1 uses a private synthetic operator/CLI route; Next E1 retains guarded legacy compatibility. Neither connects a player to the renewed backend. D08/D09 carry the missing shared edge obligations into D07's actual playable slice; see the [intermediate evolution map](UNDERTAKING.md#intermediate-evolution-obligations-the-application-edge). E1 closure does not close this track.

## Next cycles

FPC-D05 Storyteller Mission is owner-selected for E1 investigation; direction and shared D02/D04 interfaces remain unratified. Discovery may overlap; freeze shared interfaces before affected construction.

D01 E1 is ratified and the [implementation batch](../../../changes/open/document-versioning-foundation/README.md) independently READY; proceed on explicit source commission, with DV-A6 separately held. Complete D03 construction planning and readiness on the ratified inference contract; continue selected campaign authority investigation; in parallel finish existing foundation commitments. Continue selected D02 Library/Workbench on the ratified revision interface and Storyteller as domain contracts emerge. Select D08 authenticated API/web integration when the owner chooses; D09 durable operation delivery co-designs with domain/durable execution, and D07 connects the compatible player UI. The [candidate Design map](UNDERTAKING.md#candidate-design-horizon) owns the flexible sequence and launch links, including explicit deferred D01 E2 storage lifecycle and E3 scaling gates before external adoption. Carry all required outcomes across intermediate Design closures, but combine settled obligations where appropriate instead of manufacturing reviews. Effort percentages are unchanged: ratification and readiness are not source realization or playable evidence.

| Milestone | At kickoff |
| --- | --- |
| M1: provider-free deterministic distributed campaign (opening + two decisions) | NOT RUN |
| M2: one guarded real Storyteller mission publishes a scene | NOT RUN; spend permission separate |
| M3: continuing real campaign, history/resume and observed continuity | NOT RUN |

**Current focus:** foundation convergence, the selected domain investigations, and explicit successor ownership for the application edge. **Next observable milestone:** M1, a real authenticated fixture campaign on the renewed application path, not a browser mock or a terminal demonstration. **Owner decisions:** separately commission eligible E1 construction and select successor Designs; later explicitly authorize native operations and bounded provider spend when prerequisites are met. This overview selects no execution.

**Risks:** document/scene publication atomicity, provider-spend uncertainty and duplicate effect custody, remaining Worker/native qualification and the actual campaign-facing session/API boundary. These are reasons for rigorous targeted design, not for expanding gameplay scope. Mechanics, precise time, player-visible forks, UI redesign and public hosting are deliberately deferred.

**Maintenance:** at meaningful integration/priority checkpoints refresh this page and the [programme map](UNDERTAKING.md) from actual HEAD, accepted receipts and STATUS. Do not turn the overview into a second issue tracker or pretend to observe parallel chats automatically.
