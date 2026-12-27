# Infrastructure standing (2026-12-19, main e6c836bb8)

The unit audit described about 65k lines under `infra/` as "superseded, awaiting retirement". That was too loose. Nothing under `infra/` removes a capability the owner intends. Both purposes of `infra/` are kept as targets:

- **Hosted Kubernetes.** [`infra/kubernetes`](../../../../infra/kubernetes/REQUIREMENTS.md) is one Helmfile release definition for any conforming cluster. Each backing service can be in-cluster or an external managed endpoint (INFRA-REQ-01 D4).
- **Local Kind on WSL.** [`infra/kind`](../../../../infra/kind/REQUIREMENTS.md) is one Kind cluster that runs the same definition, within a memory objective (KND-10: the node uses at most 6 GiB).

The owner approved INFRA-REQ-01 D1 to D7 on 2026-12-11 ([issue](https://github.com/DenisSkulovic/offscreen-rpg/blob/bd9e61fc0827f7ebf261e61a33d7f1cb8e3be902/work/open/component-requirements/infra-req-01-infrastructure-requirements/ISSUE.md#owner-decisions)). D3 and D7 replace the custom installer toolkit with conventional Helm charts. Each old piece retires only when its conventional replacement exists. The development stack (Docker Compose, `infra/development`) is not part of this transition.

| Old source                                                              | Replacement                                                                        | Standing at e6c836bb8                                                                                                                                                                                    |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `infra/platform/postgres`, `infra/platform/gateway`, `infra/clusters`   | `infra/kubernetes/platform/{postgres,gateway}`, `infra/kind`                       | Replacement built: no expected-failure tests. INFRA-01 was demonstrated on Kind `storyhand-local` on 2026-12-11. The old source is redundant. Its removal is INFRA-REQ-01 conformance work.              |
| `infra/platform/{redis,rabbitmq,temporal,object-storage,observability}` | `infra/kubernetes/platform/*`                                                      | Replacement specified, not built: 34 expected-failure tests across the five sets. **The old installers are the only working Kubernetes path for these services and stay** until each replacement passes. |
| `infra/environments`, `infra/verification`, `infra/platform/common`     | Helm and kubectl status, `helm test` smoke checks, per-environment values (KUB-19) | Approved for retirement under D3 and D7, each piece once its replacement exists.                                                                                                                         |
| `infra/images/distribution` (Kind image loader)                         | Registry-based loading in `infra/kind`                                             | KND-4 is an expected failure until the old loader and its callers retire.                                                                                                                                |

Defects found here that belong to INFRA-REQ-01, not to this epic:

- The five platform sets carry `NOT_BUILT` todo tests, but none of their statements is marked `(not built)`. HEALTH-04's trace check will report this.
- `infra/README.md:41-43` labels only postgres, gateway and clusters as superseded. That is accurate. "Superseded" must not be extended to the other toolkit installers.
