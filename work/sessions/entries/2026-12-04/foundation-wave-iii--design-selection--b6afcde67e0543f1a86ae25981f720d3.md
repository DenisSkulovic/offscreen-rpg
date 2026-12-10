# Foundation Wave III | design selection

**Decision state: Owner direction / agreed, 2026-12-04 (Europe/Vilnius).** Following the published supplemental Opus portfolio review at `954e5b970700f7f8d6fa40f30243f7aabbcd00af`, the owner requested a single Claude Code construction chat for the planned Wave II work and agreed to launch the following five parallel design assignments. This record selects investigations, not architectures, implementation or live operations.

| Assignment | Dossier(s) | Responsibility |
| --- | --- | --- |
| LLM-D01 | [LLM execution](../../../archive/2026-12/other/2026-12-10--llm-d01-llm-execution/PROPOSAL.md) | Dependable result policy above native AI integration |
| USG-D01 | [Usage](../../../backlog/usage/PROPOSAL.md) | Modality-neutral provider expense custody |
| AUTHZ-D01 + ENT-D01 | [Authorization](../../../designs/archive/authz/README.md), [Entitlements](../../../archive/2026-12/other/2026-12-10--ent-d01-entitlements/PROPOSAL.md) | One coordinated designer; distinct authority questions |
| DEV-D01 E2 | [Optional local platform services](../../../archive/2026-12/other/2026-12-10--dev-d01-platform-services/PROPOSAL.md) | Native optional Redis/S3/Temporal, checkout isolation, credential boundaries |
| UI-D01 | [Frontend foundation](../../../archive/2026-12/other/2026-12-10--ui-d01-frontend-foundation/PROPOSAL.md) | Existing mainstream Web stack, real initial consumer, reusable UI/state conventions |

Use the existing LLM/USG/AUTHZ/ENT dossiers rather than duplicate their assignments; preserve separate authority records for AUTHZ and ENT. DEV-D01 E1 remains archived and terminal; its successor owns the next bounded evolution. No domain construction, provider activation or new commercial policy is selected. Provider-expense custody is distinct from billing/payment; avoid text-only assumptions. Credible future changes are design pressures, not speculative implementation requirements. The portfolio recommendations remain input for the respective owners and any needed explicit decisions; no blanket ratification or weakening of C01/H01/H02, storage/native or authorization gates. Wave II construction is separately commissioned and retains custody of shared source, manifests, CI and lockfile. New assignments must refresh actual main and coordinate contract seams without rewriting concurrent packets.

**Evidence:** inspected published main `2745d9dae236a157532f35a4cf4ad45aa0c0c0ce` (MONO A1/A2 readiness corrections), the existing four dossiers, archived DEV/INFRA, selected portfolio report, development source anchors and Web stack conventions. Usage and AuthZ workspace manifests absent; Entitlements and AuthN Web manifests present. Local checkout/dirty files unobserved by ChatGPT. Behavioral tests, native operations and provider calls NOT RUN (documentation selection only). Next: five dedicated design-owner chats, candidate-bound investigation and ordinary lifecycle review.
