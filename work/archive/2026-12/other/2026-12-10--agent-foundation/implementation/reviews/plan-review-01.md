# Agent foundation | Combined packet-readiness review 01

**Standing.** One independent read-only reviewer, in a fresh context separate from the packet author, reviewed on 2026-12-04 per [packet-readiness review](../../../../../../../.agents/rules/review-policy.md#plan-review).

- Planning revision: `main` `d278c71ad33b947c5c99e34ea3290f16c861920d`.
- Integration target: `implementation/agent-foundation` `a9805fd50`.
- The architecture was not re-reviewed.

**Reviewer's own runs:**

- Agents unit 24/24, Models unit 79/79, `test:openrouter` 15/15 (isolated form).
- `module-graph` fails only on pre-existing `scripts/repo-tools` errors.
- `tsc` 5.9.3 probes: TS18003 for an empty include, TS5097 for `.ts` specifiers, TS2550 for `isWellFormed` under `lib ES2023`.

**Reviewer verified:**

- Installed `ai@7.0.183`, `yaml@2.9.1` (all eight SKL §4 options present) and the `@temporalio/*@1.24.0` anchors.
- The `./turn` Workflow-safety closure is achievable.
- Cross-package `@offscreen/agents/{turn,composition}` resolution works under NodeNext and Node 24 type stripping.

## Reviewer verdicts at `d278c71ad`

| Change | Verdict                                                                      |
| ------ | ---------------------------------------------------------------------------- |
| AGF-01 | NOT READY (F01 High), dependency-gated on EG-1                               |
| AGF-02 | READY                                                                        |
| AGF-03 | READY (dependency-gated: AGF-02)                                             |
| AGF-04 | READY (dependency-gated: AGF-02)                                             |
| AGF-05 | READY (dependency-gated: AGF-01, AGF-03, AGF-04), with mechanical conditions |
| AGF-06 | NOT READY (F02 High), dependency-gated on AGF-05                             |

## Findings and custodian disposition

All corrections were applied in packet text in the same publication. "Packet text" means mechanical.

| ID  | Sev    | Change         | Finding                                                                              | Disposition                                                                                                                                                                                                                                                                                           |
| --- | ------ | -------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F01 | High   | AGF-01         | The lane would need a runtime `ai` import that the frozen predecessor forbids        | **Corrected in plan.** An injected structural `invokeNative` port (the predecessor's own pattern). The `generateText` composition lives only in callers. Confirmed by a focused re-check at the EG-1 refresh.                                                                                         |
| F02 | High   | AGF-06, AGF-01 | No durable step entry: the lexical owner cannot cross Activities                     | **Corrected in plan, per record §2.3 and the §2.4 owner row.** AGF-01 adds `stepOperation(operationId, executor, request)`, authorized per call against the recorded exact-Run binding, with unit negatives. AGF-06 `generateAgentStep` uses it. Confirmed by a focused re-check at the EG-1 refresh. |
| F03 | Medium | AGF-01         | The predecessor is still draft and streaming is pending                              | The EG-1 refresh list is recorded in AGF-01 CHANGE and PROOF                                                                                                                                                                                                                                          |
| F04 | Medium | AGF-05         | The T01 tsconfig includes a file T02 creates                                         | The tsconfig globs the fixtures directory as well                                                                                                                                                                                                                                                     |
| F05 | Medium | AGF-02         | T04 needs T02                                                                        | T04 now runs after T02. T02 and T03 stay parallel.                                                                                                                                                                                                                                                    |
| F06 | Medium | AGF-05/06      | `.ts`-to-`.ts` imports conflict between tsc and Node                                 | The test tsconfigs set `allowImportingTsExtensions` and `erasableSyntaxOnly` and use `.ts` specifiers                                                                                                                                                                                                 |
| F07 | Medium | AGF-03         | `isWellFormed` is not typed under ES2023                                             | Use `/\p{Cs}/u`. The tsconfig is unchanged.                                                                                                                                                                                                                                                           |
| F08 | Low    | AGF-03/04/05   | Unversioned skill tool names                                                         | Renamed to `load_skill_v1` and `read_skill_resource_v1`                                                                                                                                                                                                                                               |
| F09 | Low    | README, AGF-04 | A false AGF-03→AGF-04 edge; README collisions missing                                | The edge is dropped. The package README/CONTRACT collisions are listed.                                                                                                                                                                                                                               |
| F10 | Medium | AGF-04         | The location of the control-tool names is undefined, and a singleton case is missing | `SKILL_CONTROL_TOOLS` lives in AGF-02 `src/turn/control-tools.ts`, used by AGF-03 and AGF-04. The singleton-batch case is added.                                                                                                                                                                      |
| F11 | Low    | AGF-02         | "Module graph passes" is impossible on this baseline                                 | Changed to "no new violation"                                                                                                                                                                                                                                                                         |
| F12 | Medium | AGF-05/06      | Undecided fixture sourcing from unexported Agents tests                              | Skill bytes are read by a fixed path (read-only `fs`). Operations and the D2 scenario are re-declared in Models fixtures.                                                                                                                                                                             |
| F13 | Low    | AGF-06, README | Stale HELD standing                                                                  | PROPOSED, dependency-gated, with exact remaining gates                                                                                                                                                                                                                                                |
| F14 | Medium | AGF-06         | T01 `worker.ts` imports T02 `activities.ts`                                          | `worker.ts` moved to T02                                                                                                                                                                                                                                                                              |
| F15 | Low    | AGF-03         | `activation.ts` is not in record §3.3                                                | Noted as a reconciled addition                                                                                                                                                                                                                                                                        |

The custodian also corrected stale standing text in the record's §2.4 owner row: it is now owner-accepted and reads `namespace` per refocus N2.

## Standing after correction

| Change | Standing                    | Remaining before dispatch                                                                                                                                                     |
| ------ | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AGF-02 | **READY**                   | Commission                                                                                                                                                                    |
| AGF-03 | **READY**, dependency-gated | AGF-02 joined; commission                                                                                                                                                     |
| AGF-04 | **READY**, dependency-gated | AGF-02 joined; commission                                                                                                                                                     |
| AGF-05 | **READY**, dependency-gated | AGF-01, AGF-03, AGF-04 joined; adapter re-pin at the AGF-01 refresh; commission                                                                                               |
| AGF-01 | PROPOSED, dependency-gated  | EG-1; source-map refresh; focused re-check of F01/F02; commission                                                                                                             |
| AGF-06 | PROPOSED, dependency-gated  | AGF-05 joined; AGF-01 `stepOperation` landed; focused re-check of the F02 wiring; environment verification (A6-G00); a commission including native ephemeral-server execution |

**Not verified by the reviewer.** These remain proof obligations, not readiness findings:

- predecessor source;
- the Temporal dev server under `env -i` with no `HOME`;
- `bundleWorkflowCode` through the workspace symlink;
- that the new tests and scripts pass (they do not exist yet).
