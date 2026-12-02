# HOR-D02 | demolition checkpoint integration | owner exception 2026-12-02

**Owner direction:** conclude the bulk demolition experiment and publish its result as the new frozen development baseline before reorienting HOR. Exceptional integration authority for an intentionally incomplete, non-buildable checkpoint; not ordinary Change or Design acceptance. Do not repair imports, exports, manifests, lockfiles, routes, tests or infrastructure references; no replacements; no broad builds/tests; do not disable CI; do not mark HOR-D02 Done; do not resume development.

**Done:** verified main = origin/main = `6bf471f24e880c81bf5e833d75478061621a80ce`, clean tree, candidate worktree clean, local and remote candidate both `1b4857736fc65ab7484b994d130e02c55ec11baa`. Pushed annotated recovery tags `recovery/frozen-2026-12-02/hor-d02-pre-demolition-main` and `recovery/frozen-2026-12-02/hor-d02-demolition-candidate`. Merged `--no-ff` under the exclusive main join lock (flock on `main.lock`), preserving all twelve commits: merge `52dce7eb53d3ca8c8d5a51ba8292fb83a53f1c94`. Commit-msg hook stayed active.

**Verified (static, by name-status diff and tree counts):** 749 D, 0 A/M; 5,905 to 5,156 files; no deleted migration, schema declaration, infra/Helm/CI file, `.github`/`work`/`docs`/evidence path. **Activation:** CI workflows are check-only with read-only permissions; no deploy, migration, registry or webhook; no GitOps manifest. **Branch protection:** GitHub reports main unprotected, so there was none to retain or bypass.

**Not run:** install, build, typecheck, tests, any SQL/native proof. Expected CI failures are not a repair campaign.

**Remaining:** see the obligations in [D02](../../../designs/open/legacy-source-retirement/README.md#demolition-checkpoint-integration-owner-exception-2026-12-02). Next owner decision: how HOR reorients from this baseline; nothing commissioned.
