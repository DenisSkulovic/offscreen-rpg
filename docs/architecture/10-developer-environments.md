# Developer environments | three coding agents, one workstation

**Current orientation (main `1a3324af18a2f0d58808d576e90da7e95c7c5138`, source/receipt reading only):** ordinary full-slot dev startup, reserve/attach and park remain the baseline. The v2 CLI also accepts explicit Agent Worker opt-in; this is not arbitrary role/profile selection. The bounded [Agent Worker E1 source acceptance](../technical/platform/agent-worker.md) records owned activation, then native `normal` failure (`agent-exec-lease`) and remaining matrix NOT RUN. [Developer Environment Reliability E1](../../work/designs/archive/developer-environment-reliability/implementation-record/README.md) owns the correction path: session identity, artifact identity, incarnation-bound evidence and image-factory custody. Do not infer these corrections are joined to main from planning or local branch reports. The [API opt-in](../technical/platform/developer-environments.md#api-foundation-e1-opt-in) is selected, not established as an implemented command on this baseline. Keep the historical DXK09/DXK11 measurements below separate from present optional-role behavior. For actual commands and refusals use the [runbook](../runbooks/dev-worktree-stacks.md); no live operation is authorized here.

**Question:** How can several coding agents work on Offscreen RPG without overwriting each other's code, game data, running services or ports?

**Audience:** humans first. This page explains the selected model and separates three things: the **current source** (commands and declarations that exist), a **dated runtime observation** (what one run saw) and the **selected target** (not yet commands).

**Current source.** `pnpm dev` starts the Tilt graph for this checkout's owned slot on `kind-offscreen-dev`; the slot runs the six declared application roles of the development profile (`infra/workloads/profiles/development.yaml`; [topology: Current deployment declarations](../technical/platform/topology.md#current-deployment-declarations)). `pnpm dev:reserve` and `pnpm dev:attach` are source-tested registry commands that do not start Pods. Profile activation (`dev:up --profile`) and guarded release (`dev:release`) are not commands: the DXK10 packet that proposed them was cancelled on 2026-11-24 and is not Done. `pnpm dev` still attempts the full six-role stack.

**Dated observation (integration `undertaking/storyteller-workshop@8a782ffd`, 2026-11-23).** A fresh worktree started an owned full six-role environment unattended, reached current-generation readiness and parked with tenant state intact. DXK11 removed redundant Kind imports: where both nodes already contain the canonical image digest, aliases are created locally rather than reimporting the same image. Cluster absence during reserve/attach was proven with an isolated temporary registry, not by inspecting a live cluster. Original parked activation took 376 s with ten redundant Kind imports; the later DXK11 115.8 s run incurred a genuine new artifact plus two node imports, so it **does not** measure a pure same-image warm restart, which is still to be established. Cross-checkout handoff of a provisioned environment remains design, not a command.

```mermaid
flowchart LR
  S["Checkout source"] --> Q{"Need runtime?"}
  Q -->|No| T["Edit + focused tests"]
  Q -->|Yes; today| F["Owned full six-role slot"]
  Q -->|Yes; selected target, not a command| P["Reserve + attach + selected profile"]
  F --> V["Verified image / synced generation / readiness"]
  P --> V
  V --> K["Park own workloads; keep tenant data"]
```


**To operate it:** [dev runbook](../runbooks/dev-worktree-stacks.md). **For the exact engineering guarantees:** [developer environment contract](../technical/platform/developer-environments.md). **For recorded proof:** [DXK09](../../work/changes/archive/2026-11/infrastructure/2026-11-22--dxk09-isolated-parallel-development-stacks/PROOF.md), now archived as superseded with residual acceptance in `infra/verification/CAPABILITIES.md`. Do not use this picture as execution permission.

## The idea in one minute

An implementation agent works on a particular piece of the game. A **worktree** gives it separate source files. An **environment** gives it a separate address and, when needed, a place to run the game. A **tenant** gives it separate saved data. All environments share the same underlying workstation and some database/object/workflow servers.

Three programmers need not run three complete copies of everything. One may edit source and run unit tests without a game server. Another may need a browser. A third may need the full application. Each should consume only the resources its task actually needs.

```mermaid
flowchart TB
    H["One developer workstation"] --> A["Agent A · separate code"]
    H --> B["Agent B · separate code"]
    H --> C["Agent C · separate code"]
    A -.->|"when needed"| E1["Environment A"]
    B -.->|"when needed"| E2["Environment B"]
    C -.->|"when needed"| E3["Environment C"]
    subgraph Dev["Shared development Kubernetes cluster · kind-offscreen-dev"]
        E1
        E2
        E3
        DB[("PostgreSQL · separate databases and users")]
        Obj[("S3-compatible storage · separate buckets/credentials")]
        T["Temporal · separate namespaces and queues"]
    end
    E1 -.-> DB
    E1 -.-> Obj
    E1 -.-> T
    E2 -.-> DB
    E2 -.-> Obj
    E2 -.-> T
    E3 -.-> DB
    E3 -.-> Obj
    E3 -.-> T
    L["Release acceptance cluster · kind-offscreen-release"] -.- H
```

**Important distinction:** the small environment boxes are **not** separate Kubernetes clusters. The release lab is a different cluster with a different purpose; it must not be repurposed as an extra development stack.

## What is running, and when?

```mermaid
flowchart LR
    Code["Change and worktree"] -->|"no infrastructure required"| Tests["Source edits and focused tests"]
    Code -.->|"optional"| Reserve["Reserve environment ID"]
    Reserve -.->|"later"| Attach["Attach source checkout"]
    Attach -.->|"on demand"| Active["Activate required application roles"]
    Active -->|"finished / capacity failure"| Park["Park application workloads"]
    Park -.->|"need it again"| Active
    Park -.->|"explicit safe release"| Release["Release reservation"]
```

Reserve and attach are today's registry CLI. The rest of this diagram, especially per-profile activation and release, is a selected target that no command implements (DXK10 was cancelled). `pnpm dev` still attempts a **full six-workload application stack**. Consult the [runbook's current commands](../runbooks/dev-worktree-stacks.md#what-works-on-the-integrated-branch).

## What a full application stack contains

| Role | Plain-language job |
| --- | --- |
| Web | What you see in the browser |
| API | Authentication and HTTP requests |
| Game Authority | Decides authoritative changes to game state |
| Control worker | Coordinates selected background operations |
| Executor worker | Runs Storyteller execution tasks |
| Relay worker | Moves durable notices into workflows |

These six roles are application processes, **not** six separate full copies of PostgreSQL, S3 or Temporal. They may share one development image artifact while running different commands. An environment that needs fewer roles should eventually activate only its proven dependency-closed profile.

## The two most important safety rules

**Your environment is yours.** An authorized agent may modify or park its own workloads, but it must not kill another agent's processes, adopt its ports, use its database identity, or reset shared infrastructure to fix its own test. When a slot stops, its saved data and tenant secrets remain.

**A failed startup does not get to occupy half a stack.** If an agent requests a complete stack and readiness fails, the intended behavior is to park **all its attempted application roles**, verify cleanup, and report whether the cause was capacity or a software defect. If cleanup fails, report `rollback-incomplete`; do not claim the slot is parked. This has focused test evidence in the DXK09 receipts, but is not an accepted unattended workflow.

```mermaid
flowchart TD
    Need["Agent needs a runtime"] --> Check{"Ownership + capacity OK?"}
    Check -->|No| Backoff["No mutation · work without runtime or defer"]
    Check -->|Yes| Launch["Start only the requested roles"]
    Launch --> Ready{"All required roles healthy and current?"}
    Ready -->|Yes| Work["Run focused proof"]
    Ready -->|No| Roll["Park the attempted owned roles"]
    Roll --> Verify{"Park verified?"}
    Verify -->|Yes| Backoff
    Verify -->|No| Incident["Report rollback-incomplete · no false success"]
    Work --> Stop["Park when finished; keep data"]
```

This is a **selected fail-closed behavior model**. It is not evidence that every branch and failure mode has been tested live.

## Why images and Tilt became difficult

A **container image** is a packaged runtime. **Kind** makes that image available to Kubernetes. **Tilt** watches source edits and updates a development environment. **Kubernetes** runs Pods. If image loading and Tilt independently rewrite what a Pod should run, a green Pod may still contain an old image.

The selected correction is simple to state: **image preparation returns one verified artifact; Tilt owns the desired active development Deployment; Kubernetes replaces Pods; readiness only observes**. This architecture decision is documented precisely in the [technical contract](../technical/platform/developer-environments.md#one-owner-for-the-active-development-image) but its integrated-code proof is the recorded DXK09 evidence and the capability catalog, not this page. An unverified local image-generation fix must never be described here as shipped.

## What is proven versus still ahead?

| Capability | Evidence tier at the 2026-11-23 checkpoint (not re-run for this page) |
| --- | --- |
| Two distinct live development stacks and isolated source changes | Live-observed in earlier DXK09 receipts |
| Stop one stack without stopping another | Live-observed in earlier DXK09 receipts |
| Separate SQL, object-storage and Temporal tenants | Live-observed in bounded earlier trials |
| Fully unattended new-worktree startup and current-image readiness | Dated observation above; **not an accepted gate** |
| Automatic partial-start rollback | Local Cursor tests reported; integrated acceptance pending |
| Reserve and attach without launching pods | Source-tested CLI. No live cluster observation in this Change |
| Activate Web-only/API/full profiles | **Selected target, not implemented** (DXK10 cancelled) |
| Three simultaneously productive implementation agents | End-user goal; not yet demonstrated |
| Four healthy full application stacks | Separate capacity target; unproven on this machine |
| Real browser OAuth and complete game/release acceptance | Separate outstanding proofs |

**Next:** the residual acceptance moved out of [DXK09](../../work/changes/archive/2026-11/infrastructure/2026-11-22--dxk09-isolated-parallel-development-stacks/CHANGE.md) (superseded, no blanket PASS) is owned by `infra/verification/CAPABILITIES.md`; the cancelled [DXK10](../../work/changes/archive/2026-11/platform-operations/2026-11-23--dxk10-demand-driven-dev-lifecycle/CHANGE.md) remains the historical proposal for demand-driven activation. Do not demand four full stacks merely to let three agents edit and test code.

## Find the next layer

| You want to know… | Read |
| --- | --- |
| Which developer commands are safe today? | [Worktree development runbook](../runbooks/dev-worktree-stacks.md) |
| Which component owns image builds, Tilt, Kubernetes and readiness? | [Developer environment technical contract](../technical/platform/developer-environments.md) |
| What exactly passed and failed? | [DXK09 operational proof](../../work/changes/archive/2026-11/infrastructure/2026-11-22--dxk09-isolated-parallel-development-stacks/PROOF.md) |
| What did the cancelled idle-reservation and partial-profile proposal say? | [DXK10 historical proposal](../../work/changes/archive/2026-11/platform-operations/2026-11-23--dxk10-demand-driven-dev-lifecycle/CHANGE.md) |
| Why is release testing isolated from development? | [Infrastructure restructuring program](../../work/changes/backlog/platform-operations/INFRA-RESTRUCTURE-PLAN.md) |
