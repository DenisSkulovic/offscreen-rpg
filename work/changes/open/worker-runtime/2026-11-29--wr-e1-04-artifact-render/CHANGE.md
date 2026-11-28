# WR-E1-04 | Dormant immutable artifact and workload rendering

**Standing:** READY (dependency-gated) per [review 02](../READINESS-REVIEW-02.md) at `98f3c841388e7211df179980d1b7fb16a10147c7`; WR-E1-IR-H02 CLOSED; not commissioned. **Base:** main `38b4a2da9d0a47f8569a687c596c25f5e05bb1d1`; target `implementation/worker-runtime`. [Group](../README.md), [source map](../SOURCE-MAP.md#04-artifact-and-render), [canonical application contract](../../../../../docs/technical/platform/agent-worker.md).

**Outcome:** Provide the existing dev image authority with a distinct frozen agent artifact, and a dev-only optional Helm deployment. No public activation or live mutation.

**Dispatch requires:** 02 joined; may parallel 03; build commands only on fake fixtures, actual image build after 03/05 and independent READY verdict, owner commission, branch guard, exact affected source drift reconciliation. No live authority implied.

**Scope:** Own `infra/images/development/{Dockerfile,image-plan.mjs,build.sh,load-dev-slot-image.sh}`, distribution loader, optional Helm binding/render and graph render only; focused tests. No Tilt/session/lifecycle ownership until 05. No release changes.

Read [tasks](TASKS.md) and [proof](PROOF.md). Tasks serial unless explicitly stated. Parent owns focused source checks, receipt, archive and serialized join to Design target only; see group. No shared main merge, default coding agent, broad research or unassigned suites. Source-only gate, all native obligations transfer to WR-E1-06.
