# WORKER-07A | Reclaim the worker container image

**Baseline:** `b85f9e5b590b7580b8056f477ce509e23829da24` (WORKER-06B-R1 published; native A–E receipt reused, suite NOT re-run).

**Decision:** Owner direction. Bounded packaging correction of the existing release worker image. No Kubernetes, Helm, Tilt, or shared pin changes.

**Proof:**

- `node --test infra/images/release/test/dockerfile-guard.test.mjs` PASS (5/5)
- Built `offscreen-worker-verify:b85f9e5b5` image ID `sha256:5add23ee04c22fac0160418148ef9adae798140f5bf63d63976a614468db5df2` (946MB) via `OFFSCREEN_LAB_WORKER_IMAGE` + `bash infra/images/release/build-worker.sh`
- Image CMD `node apps/worker/dist/main.js`, user `node`, EXPOSE 3003, no baked `WORKER_ROLE` or application secrets
- Contains `apps/worker/dist/main.js`, probe role modules, `@offscreen/temporal-runtime` dist, `@temporalio/core-bridge` native `index.node`
- Owned container smoke: `/startup` 200, `/live` 200, `/ready` 503; SIGTERM exit 0; draining/stopped diagnostics; container removed; no SIGKILL; unrelated containers untouched

**Remaining:** Development profiles/Tilt still expect `dist/src/bootstrap/*-main.js` and `tsconfig.dev.json`. No Kubernetes deployment. Active Temporal execution inside the image unproven.
