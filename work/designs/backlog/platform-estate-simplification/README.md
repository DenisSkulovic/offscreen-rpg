# Platform-estate simplification | backlog candidate

**State:** candidate recorded 2026-12-03 from foundation-renewal [pass 03](../../committee/foundation-renewal/pass-03.md) finding X-05 (reviewed `93000a81e`). **Not selected, not designed, not commissioned.** No owner decision, no scope, no successor Design or Change exists. Ordinary product development does not wait on it.

**Observation (pass-03 measurement, not re-measured here):** custom platform and verification estate outside the nine foundation designs: `infra/platform` about 78k lines (about 16k non-test lines of observability custody/receipt/identity installer under `infra/platform/observability/`; about 16k lines for `redis` and `rabbitmq` with no application consumer), `infra/verification` about 38k, `tools/dev-environments` about 60k (the last is DEV-D01's scope). INFRA-D01 E1 deliberately keeps the existing platform Helm releases.

**Candidate question for a future design (owner/coordinator to select):** can the installers be replaced by upstream charts plus values files and unconsumed platforms be retired, without losing retained PVC/history or any safety proof? Start from the standard-first rule in the architecture laws; the burden of proof is on what is kept.

**Release intent constraint (2026-12-07):** the owner intends release to run the whole infrastructure as a real company would, with observability retained outside the cluster (see [release environment](../release-environment/README.md)). Unconsumed-today is not a reason to retire a platform; evaluate every retirement against that intent first.

**Sequencing constraint:** after foundation construction lands; INFRA scope C changes `artifacts.mjs`/`artifact-history.mjs` inside this machinery and must not be blocked or widened by this candidate.

**Owner:** owner/coordinator. Next step if selected: a normal Design opening through [work authority](../../../../.agents/rules/work-authority.md) and the [design method](../../../../.agents/rules/target-driven-renewal.md); nothing else is authorized by this record.
