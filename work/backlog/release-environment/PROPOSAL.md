# Release environment | deferred design proposal

**State:** owner intent recorded 2026-12-07. **Not selected, not designed, not ratified, not commissioned.** No scope, Change or queue entry exists. This page records the intent so that deletion and simplification work can be judged against it. It authorizes nothing.

**Settled since (2026-12-11).** Questions 1 to 4 below are answered by the owner's decisions in [INFRA-REQ-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/bd9e61fc0827f7ebf261e61a33d7f1cb8e3be902/work/open/component-requirements/infra-req-01-infrastructure-requirements/ISSUE.md): every platform service is in the release definition as upstream charts plus values, enabled per environment; one Kind cluster replaces both; the toolkit installers are retired as each service is replaced. Question 2 is answered the same day: the cluster only collects and exports telemetry to a backend in a separate failure domain, a managed service or separate stack when hosted and a workstation Compose instance on Kind ([release observability](../../../infra/kubernetes/platform/observability/REQUIREMENTS.md)).

**Deferred by the owner (2026-12-24).** The local development environment has priority. Kubernetes and Kind stay maintained, and a change that needs them is still made there, tested offline and marked as not proven live; no cluster is created or run until the owner returns to it. The first step then is a run on Kind of what is listed in the [release definition](../../../infra/kubernetes/README.md).

**Owner intent (2026-12-07).** The release environment is a Kind cluster that runs the whole infrastructure as it would run in a real company (database, gateway/edge, Temporal, Redis, observability and the other platform services the product needs). Observability must not share the cluster's failure domain: if the cluster is lost, its telemetry and history must survive, so retention is held outside the cluster (shipped out, or hosted elsewhere).

**What exists today.**

- The previous release estate: `kind-offscreen-release` on workstations and its installers under `infra/platform/*`, `infra/environments`, `infra/clusters/kind` and `infra/verification`. Retained as recovery; see [infra/README.md](../../../infra/README.md).
- The ratified deployment-testing slice `kind-offscreen-test`: [compatibility and delivery](../../../docs/system/compatibility-and-delivery.md#environment-parity). It is not the release environment.
- In-cluster observability only. It shares the cluster's failure domain; see [observability](../../../infra/kubernetes/platform/observability/REQUIREMENTS.md). No off-cluster retention exists.
- Fuller monitoring existed only on the retired dev cluster: [eight Grafana dashboards](https://github.com/DenisSkulovic/offscreen-rpg/tree/cf06088f5/infra/platform/observability/dashboards), [what each service was expected to report](https://github.com/DenisSkulovic/offscreen-rpg/tree/cf06088f5/infra/platform/observability/coverage) and the [collection settings](https://github.com/DenisSkulovic/offscreen-rpg/tree/cf06088f5/infra/platform/observability/values/profiles/dev). Release never had them; start from these instead of writing new ones.

**Open questions for a future Design.**

1. Which platform services belong in release, and which of today's installers are the ordinary way to run them versus replaceable by upstream charts plus values ([platform-estate simplification](../platform-estate-simplification/PROPOSAL.md))?
2. Where does off-cluster observability live (host, separate small cluster, managed service), and what is shipped to it?
3. How do the deployment-testing cluster and the release cluster relate (same chart and profiles, different values)?
4. What replaces the retained `kind-offscreen-release` state, and what is its data-disposition path?

- Hosted-release prerequisites named before this proposal (TLS, DNS, backups, capacity) and the changed-generation release procedure: [deployment sequencing](https://github.com/DenisSkulovic/offscreen-rpg/blob/95ee240012257ed3c21e5df664e62678a5029407/docs/system/platform/deployment-and-compatibility.md#deployment-sequencing-and-database-compatibility).

**Constraint on other work.** Until this is designed, do not delete release-environment installers or the previous release estate on the ground that they are "legacy".
