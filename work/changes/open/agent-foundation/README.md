# Wave IV agent foundation | E1 construction group

**Design standing:**

- Wave IV E1 was owner-ratified on 2026-12-04 at `94dd32a2a883dfda0a91f658d1cda76fb66f47c6` ([acceptance](../../../designs/committee/foundation-wave-iv/OWNER-ACCEPTANCE.md), [review 01](../../../designs/committee/foundation-wave-iv/portfolio-review-01.md)).
- E1-B and the durable owner clause were owner-accepted on 2026-12-04 after [refocus 01](../../../designs/committee/foundation-wave-iv/refocus-01.md) ([final acceptance](../../../designs/committee/foundation-wave-iv/OWNER-ACCEPTANCE.md#final-acceptance-of-e1-b-owner-2026-12-04); [record §12](../../../designs/committee/foundation-wave-iv/portfolio-convergence.md#12-owner-ratification-and-centralized-correction-2026-12-04)).
- Canonical owner: [Agents](../../../../docs/technical/platform/agent-core.md#wave-iv-e1-selected-agent-foundation-owner-ratified-2026-12-04).

Planned at `main` `083c20c13` by Claude Code as central planner. **All Changes are PROPOSED.** None is Ready or commissioned. Independent packet-readiness review and an explicit owner commission per Change are still required.

## Register

| Change | Outcome | Status / gate |
| --- | --- | --- |
| [AGF-01](agf-01-models-proposal-lane/CHANGE.md) | Private Models proposal lane and structured terminal step, native no-egress proof | PROPOSED, dependency-gated on **EG-1** (LLM-D01-01 accepted and joined) |
| [AGF-02](agf-02-tool-context-composition/CHANGE.md) | TOOL, CTX and CAP functions; `./turn` and `./composition` exports | PROPOSED, no predecessor |
| [AGF-03](agf-03-portable-skills/CHANGE.md) | Bytes-based Agent Skills, digest identity, skill tools; `yaml@2.9.1` | PROPOSED, after AGF-02 |
| [AGF-04](agf-04-turn-core/CHANGE.md) | Host-neutral turn core with scripted-port unit proof | PROPOSED, after AGF-02 (AGF-03 for skill cases) |
| [AGF-05](agf-05-joint-in-process-proof/CHANGE.md) | Joint E1-A: two synthetic agents through the actual Models lane, in-process | PROPOSED, after AGF-01, AGF-03 and AGF-04 |
| [AGF-06](agf-06-durable-specimen/CHANGE.md) | E1-B provider-free durable specimen, gates D1–D8 | **HELD:** re-defense done ([refocus 01](../../../designs/committee/foundation-wave-iv/refocus-01.md), DEFENDED WITH CONDITIONS, recorded); owner acceptance of the corrected clauses, EG-2, EG-3; after AGF-05 |

## Dependencies and collisions

```text
EG-1 ──> AGF-01 ──────────────┐
AGF-02 ──> AGF-03 ──┐         ├──> AGF-05 ──> AGF-06 (held)
      └──> AGF-04 ──┴─────────┘
```

- **Source dependencies.**
  - AGF-03 extends AGF-02's `./composition` barrel and uses its `bindLocalTool`.
  - AGF-04 consumes AGF-02's `ports.ts` and CTX/CAP functions, and AGF-03's skill tools for its skill cases.
  - AGF-05 composes AGF-01's lane with AGF-02–04.
  - AGF-06 reuses AGF-05's composition and fixtures.
- **Parallel.** AGF-01 is independent of AGF-02/03/04 (different package, no shared files) and can run in parallel once EG-1 holds.
- **Ownership collisions** (serialized, not directional):
  - `packages/ai/agents/package.json`: AGF-02 adds the exports, AGF-03 adds `yaml`.
  - `src/turn/index.ts` and `src/composition/index.ts` barrels: AGF-02, AGF-03, AGF-04.
  - `packages/ai/models/package.json` and its test tsconfig files: AGF-01, AGF-05, AGF-06.
  - `pnpm-lock.yaml`: AGF-03, AGF-05, AGF-06.
- **Single manifest and lockfile custodian.** The group coordinator, on `implementation/agent-foundation`, alone edits `pnpm-lock.yaml`. It applies one lockfile change per Change, under the existing join lock. Dependency installation needs its own explicit permission at each step.

## Branches and joins

- Target: `implementation/agent-foundation`, created from `main` at the first commission.
- Per Change: `change/agf-0N-<slug>`, in its own linked worktree.
- AGF-01 also requires LLM-D01-01's source on its base. Either `implementation/llm-execution` is merged to `main` first, or the group branch is cut after that merge. Do not cherry-pick.
- No Change joins `main`. Design-level acceptance (E1-A joint proof, then E1-B) and main integration are separate owner gates.

## Held and excluded scopes

- Production Workflows, Worker roles, namespaces, funded bindings and providers: C01/H01/H02 held.
- Plugin use for new work.
- Any backlog capability.
- Legacy `src/index.ts`, `src/workflow.ts`, `src/{loop,missions,runtime,policy,telemetry}/`, `src/tools/{dispatch,registry,typed-read}.ts` and `src/context/assemble.ts` stay byte-unchanged.
- No `apps/*`, `packages/domain/*` or `packages/commerce/*` edits.

## Evidence gates

| Gate | Meaning | Owner | State |
| --- | --- | --- | --- |
| **EG-1** | LLM-D01-01 accepted and joined. `packages/ai/models/src/execution/execute-generation.ts` is absent at `083c20c13`. | Wave III pipeline | Pending |
| **EG-2** | Host Temporal CLI 1.10.1 binary installed by checksum, per the [route](../../../../infra/host/windows-wsl/README.md) | Group custodian, with installation permission | Route documented; not installed |
| **EG-3** | AGF-06 dev importer and module-graph check | Group lockfile custodian, with installation permission | NOT RUN |
