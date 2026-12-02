# First Playable Campaign | the big picture

**Checked:** 2026-11-30 · **Outcome target:** `main` · **Evidence baseline:** [`0d3752621e9b5c144d44ec675c7406ce003e3827`](https://github.com/DenisSkulovic/offscreen-rpg/commit/0d3752621e9b5c144d44ec675c7406ce003e3827) · **Evidence limit:** current repository registers and accepted source/native receipts, no new runtime test; parallel branch progress not assumed; D01 accepted source `c9216b2cd91ca466f033334b61a69f89b960ec99` and [qualification evidence](../../../../evidence/runs/2026-11-30-document-versioning-e1.md). [Programme scope, roadmap and proof](UNDERTAKING.md) · [demonstrated status](../../../../STATUS.md).

## Why are we doing this?

We want to sit down, start a story, choose what happens and watch a fictional world remember those choices across scenes. We have been building reliable engineering foundations; now those foundations must converge into a small real game. The existing exploratory POC is useful evidence, not the target implementation. Keep its usable UI where compatible; put the quality effort into durable game state, the Storyteller and its knowledge.

## Rough progress

These are **judgment estimates of completed versus remaining engineering effort and integration risk**, including inherited accepted foundations. Not measured coverage, not packet counts, not a schedule. Uncertainty at least ±20 percentage points until the new domain contracts and native adoption are investigated. Rechecked after D01 E1 owner acceptance: versioned knowledge is provisionally raised from 15% to 35%; other tracks retain their previous coarse estimates, with no credit for unverified parallel progress. Planning risk is reduced, but neither host integration nor gameplay has been demonstrated; the additional candidate Designs name work already necessary for the existing finish line.

| Major track | Complete | Remaining | Why / illustrative progress |
| --- | ---: | ---: | --- |
| Platform & durable runtime | ~70% | ~30% | `■■■■■■■■■■■■■■□□□□□□` substantial local infrastructure and native Temporal host; DER planning READY, Worker recovery and exact consumer proof outstanding |
| API, identity & web host | ~45% | ~55% | `■■■■■■■■■□□□□□□□□□□□` API E1 source accepted; native and Next integration remain separate; D08 bounded inactive source integrated 2026-12-02 (native qualification and activation outstanding); durable product API delivery (D09) and D07/M1 runtime proof still missing |
| Versioned knowledge & Workbench | ~35% | ~65% | `■■■■■■■□□□□□□□□□□□□□` D01 E1 implemented and native component qualified; D02 Library/Workbench and joint application integration still outstanding |
| Storyteller & guarded inference | ~25% | ~75% | `■■■■■□□□□□□□□□□□□□□□` isolated narrative-v1 component accepted and fixture-proven; D03 source still uncommissioned; real guarded execution and ST-J1–J4 not established |
| Campaign authority & joint play | ~15% | ~85% | `■■■□□□□□□□□□□□□□□□□□` D04 isolated E1 defended and owner-ratified, implementation proposed; native and joint play not demonstrated |
| **Overall** | **~35%** | **~65%** | `■■■■■■■□□□□□□□□□□□□□` provisional effort/risk weighting, not gameplay completeness |

Rough weights: platform/runtime 20%, edge 15%, knowledge 20%, Storyteller/inference 20%, campaign/integration 25%. Weighted estimate ~36.5%, rounded to 35% (D04 planning risk reduced; other tracks retain historical estimates pending programme-wide receipt refresh); use the numeric values, bars use twenty cells (5 percentage points per cell). The game itself is not 35% proven playable. No previous estimate applies to this new outcome; old Workshop percentage was for a different programme. Reestimate after material evidence, even if the number falls.

## Where we are

| State | Human-readable outcome |
| --- | --- |
| Established, bounded | Local distributed infrastructure, observability, Temporal host, initial generic agent foundation, qualified D01 revision engine, and the isolated Storyteller narrative-v1 component |
| In flight | Reliable developer activation/Worker qualification, database remaining gates, API E1 source accepted, Next E1 separate; native adoption deferred; D03 independently construction-ready; Library/Workbench and campaign authority in flight; E4 and harness accepted |
| Missing | Authenticated Next-to-Nest integration, real durable application operations, domain-governed Library/Workbench, guarded model execution, new campaign authority, Storyteller joint integration (ST-J1–J4) and actual integrated player path |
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

D04 checkpoint 2026-12-01: isolated E1 `d393d956244753659401d019780fb7005a36d4c4` defended and owner-ratified; [construction register](../../../changes/open/campaign-scene-authority/README.md) proposed. No actual D04 implementation, P01–P07 native evidence or M1. D04 track estimate alone refreshed (+5 points judgment); other estimates and older programme descriptions need a separate cross-track receipt refresh, not inferred from concurrent branch activity.

FPC-D05 Storyteller Mission is owner-selected for E1 investigation; direction and shared D02/D04 interfaces remain unratified. Discovery may overlap; freeze shared interfaces before affected construction.

D01 E1 is owner-accepted and component-qualified; [qualification evidence](../../../../evidence/runs/2026-11-30-document-versioning-e1.md). D02 may consume the exact revision interface, with its own authority and integration proof still outstanding. Commission independently READY D03 source construction explicitly, keeping native/funded proof separate; prepare ratified isolated D04 construction and obtain independent readiness/commission; in parallel finish existing foundation commitments. Continue selected D02 Library/Workbench on the ratified revision interface and Storyteller as domain contracts emerge. [D08 authenticated API/web integration](../../../designs/archive/authenticated-api-web-integration/README.md) is owner-ratified and independently construction-ready (12/12); native path proof and commission remain separate; D09 durable operation delivery co-designs with domain/durable execution, and D07 connects the compatible player UI. The [candidate Design map](UNDERTAKING.md#candidate-design-horizon) owns the flexible sequence and launch links, including explicit deferred D01 E2 storage lifecycle and E3 scaling gates before external adoption. Carry all required outcomes across intermediate Design closures, but combine settled obligations where appropriate instead of manufacturing reviews. The D01 track estimate reflects real component realization, not demonstrated gameplay.

| Milestone | At kickoff |
| --- | --- |
| M1: provider-free deterministic distributed campaign (opening + two decisions) | NOT RUN |
| M2: one guarded real Storyteller mission publishes a scene | NOT RUN; spend permission separate |
| M3: continuing real campaign, history/resume and observed continuity | NOT RUN |

**Current focus:** foundation convergence, the selected domain investigations, and explicit successor ownership for the application edge. **Next observable milestone:** M1, a real authenticated fixture campaign on the renewed application path, not a browser mock or a terminal demonstration. **Owner decisions:** separately commission eligible E1 construction and select successor Designs; later explicitly authorize native operations and bounded provider spend when prerequisites are met. This overview selects no execution.

**Risks:** document/scene publication atomicity, provider-spend uncertainty and duplicate effect custody, remaining Worker/native qualification and the actual campaign-facing session/API boundary. These are reasons for rigorous targeted design, not for expanding gameplay scope. Mechanics, precise time, player-visible forks, UI redesign and public hosting are deliberately deferred.

**Maintenance:** at meaningful integration/priority checkpoints refresh this page and the [programme map](UNDERTAKING.md) from actual HEAD, accepted receipts and STATUS. Do not turn the overview into a second issue tracker or pretend to observe parallel chats automatically.

**2026-11-30 API E1 bounded closure:** edge effort/risk estimate raised from ~35% to ~45% for delivered source, not demonstrated native or playable behavior. Overall remains at the current coarse estimate; do not overwrite concurrent programme progress. D08/D09 and D07 obligations unchanged; [deferred API proof](../../../../docs/technical/platform/verification-programmes.md#api-foundation-e1-deferred-native-qualification) remains before affected adoption.
