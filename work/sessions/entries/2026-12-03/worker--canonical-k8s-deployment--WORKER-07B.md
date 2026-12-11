# WORKER-07B | Define canonical Kubernetes worker Deployment

**Baseline:** `a40652b80df2ede357411f9732cca0c1cec92c56`

**Proof:**

- `node --test infra/workloads/tests/worker-deployment.test.mjs` PASS
- `node --test infra/workloads/tests/workload-chart.test.mjs` PASS
- `node --test infra/workloads/tests/render.test.mjs` PASS
- Helm section `worker` + `workerDeployment` renders one `game-worker` Deployment; ordinary release `all` baseline unchanged
- Kubernetes apply / cluster proof: **NOT RUN**

**Remaining:** Legacy worker role Deployments and dev/release profile consumers (WORKER-07C). No live cluster rollout.
