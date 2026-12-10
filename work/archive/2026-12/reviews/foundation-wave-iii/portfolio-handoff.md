# Wave III | Portfolio handoff to the single independent committee

**Prepared 2026-12-04 (Europe/Vilnius) by the Wave III planning coordinator under the owner's centralized design/planning commission.** Repository `DenisSkulovic/offscreen-rpg`, branch `main`. Observed published baseline in the commission: `ef7676870`. Actual main at start: `817b2a93bd3874fa14cd1d7d193ce39a49be027e`, three valid newer commits incorporated (`dc0c9aba4` LLM pass 04, `4bf1afd2d` ENT H01 correction, `817b2a93b` DEV G01 evidence). The candidate for review is the commit that publishes this file. Author work, not an independent verdict or owner ratification. Primary checkout clean at start; no Wave III branch or worktree exists (`git branch -a` census).

## 1. Scope and standing

| Design / Change | Exact authority | Standing after this pass | Committee asked to |
| --- | --- | --- | --- |
| LLM-D01 E1 | Candidate `e2c486663b9851994646084d1a98e1754b3747f6`, [pass 04](../../other/2026-12-10--llm-d01-llm-execution/reviews/design-review-04.md) DEFENDED | **Owner ratification pending.** [LLM-D01-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-04--llm-d01-01-native-generation-policy/CHANGE.md) PROPOSED-DRAFT, ratification-gated | Packet readiness conditional on ratification; no design re-litigation |
| USG-D01 E1 | Ratified `1b552d7950c25b420925881272526d07ab4543c6` | [USG-D01-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-04--usg-d01-01-provider-expense-custody/CHANGE.md) PROPOSED, local-source readiness corrections recorded | Packet readiness |
| AUTHZ-D01 E1 | Ratified/promoted `d20fd36e0352692ede07593d44452aa7c4908ff6` | Source-free; no Change. No shared-contract contradiction found (§3) | Confirm no contradiction |
| ENT-D01 E1 | Ratified `26e18f5764376b597cae81880ed93b6fa8cc02ed` | [ENT-D01-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-04--ent-d01-01-pure-eligibility/CHANGE.md) PROPOSED; ENT-R01-H01 corrected at `4bf1afd2d`, planner probe added | Focused H01 readiness + packet readiness |
| DEV-D01 E2 | Ratified `0a725f19a0d4fb85e6a278f85a3596459672bdba` | [DEV-D01-04](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-04--dev-d01-04-host-identity/CHANGE.md) PROPOSED with G01 PASS; new [DEV-D01-05](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-04--dev-d01-05-redis-cache/CHANGE.md), [DEV-D01-07](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-04--dev-d01-07-temporal-dev/CHANGE.md) PROPOSED; [DEV-D01-06](../../other/2026-12-10--dev-d01-platform-services/implementation/dev-d01-06-object-store/ISSUE.md) PROPOSED, evidence-gated | Readiness for 04/05/07; packet review for 06 (commission needs C-G01) |
| UI-D01 E1 | Ratified `299c5d8e4a9f07a8b16514b6153794a524f3494f` | [UI-D01-01](../../other/2026-12-10--ui-d01-frontend-foundation/implementation/EPIC.md) READY + commissioned (unchanged); shared-file custody reconciled | Confirm custody only; no re-review of the packet |

## 2. Corrections and actual evidence produced in this pass

| Item | Evidence | Effect |
| --- | --- | --- |
| LLM installed seam check | Local read-only: Models manifest `a81c32b6`, adapter test `f9838fe8` unchanged; installed `ai` 7.0.183, `@ai-sdk/provider` 4.0.39 (`LanguageModelV4Middleware.wrapStream`, `LanguageModelV4StreamPart`), `parseCompleteOutput`, `onStepEnd`, `streamRetries` omission text present in installed declarations; Node 24.19.0 | Guard can live in private Models source with **type-only** provider imports; native compositions stay in the dev-only isolated harness. Packet mapped (SOURCE-MAP). |
| USG anchor verification | All 27 SOURCE-MAP blobs byte-identical locally; role bootstrap scripts match S2 assertion predicates; history guard accepts a reviewed SQL tail | Packet stands; no architecture change. |
| USG census | Actual G01 queries run: no runtime Usage callers; extra migration callers `cli.ts` (`dev:migrate`) and three legacy dev-slot tenant migrators | G04 must accept ordinary `dev:migrate` exposure; legacy migrators fail closed (P-M01). T01 script spec made exact. |
| ENT H01 | Installed Zod 4.6.5 probe: years 0000/9999 accepted; +010000/−000001 finite but rejected; equality inactive | Confirms the published discriminating fixtures; evaluator tests NOT RUN. |
| DEV G01 | Already PASS at `817b2a93b` (owner-executed R3, 7 scenarios, caller census). Not rerun; no drift in pins | Indispensable pre-readiness evidence for A complete. |
| DEV B/C/D | Pinned upstream sources read: Temporal CLI v1.10.1 Dockerfile `5cf39bc7` / bake `66156cf2`; SeaweedFS 4.54 `Dockerfile.go_build` `22e46742`, `entrypoint.sh` `fca7c82b` | **TMP-P01:** Temporal image runs as UID 1000 with no `/data`; volume moved to `/home/temporal` (conventional ownership copy-up). SeaweedFS needs root entrypoint (no `user:`), FIPS default noted for C-G01. Three packets written. |
| Shared custody | UI/DEV Web files, UI/USG lockfile, USG migration numbering | Resolved in §6. |

The commission authorized a bounded synthetic TLS fixture. It was not rerun because the owner-executed R3 receipt (exact specimen SHA256 `16499c88…`) already proves rewrite, SSR fetch, exclusive peer trust and watcher replacement on the installed pins, and nothing has drifted. Rerunning would add cost without adding evidence.

## 3. Portfolio composition check

- **Ownership separation (unchanged):** Models/LLM own logical attempts, deadline and validation sequencing (offline). AI owns physical provider composition and final wire. Usage alone owns money, the task envelope, one-use dispatch permits, settlement and unknown-effect recovery. Domain owners own resource authorization (AUTHZ contract, no standalone package). ENT owns pure account eligibility only (operation grants excluded). No Change crosses these: LLM-D01-01 touches only `packages/ai/models`, USG-D01-01 only Usage/DB-migration/registry, ENT-D01-01 only Entitlements.
- **Actor/beneficiary/payer:** ENT eligibility binds account + beneficiary + capability. Usage binds payer account + owner user + actor + beneficiary immutably per operation; current authority arrives through the private `checkCurrentAdmission` fixture callback only. Real identity mapping stays C01. No permissive fake funded authorization exists in any packet: Usage's permit is fixture-only and private, and LLM's financial disposition is a typed fixture input.
- **Transaction order (C01, held):** finance advisory lock `714092631` first, then actor/delegation → payer → resource → grant/policy roots; reads after locks; DB clock; no provider I/O under locks (canonical [spending boundary](../../../../../docs/technical/platform/spending-and-entitlements.md#selected-authority-and-dispatch-boundary), pass 04 §5).
- **Logical vs physical attempts:** LLM logical attempts ≠ Usage `usage_attempt` (physical send) ≠ local fixture POST count. Each is counted separately in LLM-D01-01 T01/T03 and USG G03.
- **Dispatch/result custody:** acknowledged `reserved→dispatch_committed` is the financial cutoff. Result artifacts sit outside Usage. LLM accepts a result only after compatible terminal facts and owner closure; previews are provisional.
- **AUTHZ:** canonical security/spending/ENT contract edits after promotion `4808315a5` (only `5f20e2b80` Usage ratification) were inspected and are compatible. No contradiction to reconcile. Future consumer obligations G-AUTHZ-01–04 and AUTHZ-M01/M02 are preserved.

## 4. Remaining indispensable Critical/High holds

| Hold | Disposition |
| --- | --- |
| AI/USG **C01** (Critical) | Selected-scope exclusion: all Wave III Changes are offline/provider-free. Funded or nominally free external inference needs a future joint AI/USG/LLM/AUTHZ/ENT Change with real SQL, receipt and permission proof plus explicit paid approval. |
| LLM-IR-H02 | C01-only; read-only stable locator proof in that joint Change. |
| AI H01 / USG H01 legacy custody | No retirement or import in any packet; legacy source, history and liabilities preserved. |
| AI H02 / Worker/Temporal durable | Excluded; DEV-D01-07 provides only a dev server, no Worker/workflow activation. |
| DBF-H03/G2 (release DB roles/target) | USG G04 holds main integration until ordinary `dev:migrate` exposure is accepted; no release migration. |
| LLM streaming proof | Evidence-gated: failure holds streaming, complete-only may proceed. |
| DEV C perimeter (H02/H03 realization) | Evidence-gated: C-G01 native feasibility before commission. |
| ENT-R01-H01 | Corrected; awaits this committee. |

No Ready status is self-awarded. Only UI-D01-01 is READY (earlier independent pass).

## 5. Construction schedule

One serial lane with one inexpensive executor at a time. Each Change is commissioned separately, gets its own branch from verified main at dispatch, and joins only its Design target.

| # | Change | Entry condition | Shared-file notes |
| --- | --- | --- | --- |
| 1 | UI-D01-01 | already commissioned; G02 dispatch census | owns Web deps/transpile, lockfile importer, eslint |
| 2 | ENT-D01-01 | committee READY + owner commission | entitlements only |
| 3 | DEV-D01-04 | committee READY + commission | Web scripts/rewrite (disjoint from UI) |
| 4 | USG-D01-01 | committee READY + commission | lockfile regeneration after UI; migration `0001` (stop if another migration lands first) |
| 5 | LLM-D01-01 | owner ratification + committee READY + commission | Models only |
| 6 | DEV-D01-05 | READY + R-G00 + CACHE namespace confirmation + commission; after 04 joined | root alias, launcher/config |
| 7 | DEV-D01-07 | READY + T-G00 + commission; after 05 joined | launcher/config |
| 8 | DEV-D01-06 | C-G01 PASS + OBJ agreement + READY + commission; after 07 joined | launcher/config, object-storage script |

Native qualifications (USG G03, DEV native, LLM memory/streaming, UI G05) run under their own separate authority after each source join. They never block unrelated rows.

## 6. Custody rules (resolved before dispatch)

- **Web files:** UI owns deps, `transpilePackages` and Layout docs. DEV-D01-04 owns scripts, rewrite/resolver and command docs. The later main integrator merges main, preserves both owners' hunks and reruns both owners' focused checks.
- **Lockfile:** written only by UI and USG. It is never hand-merged: regenerate natively on the merged manifests and verify that only expected importers change.
- **Migrations:** USG `0001_provider_expense_custody` is the only planned migration. Any other migration landing first stops USG for renumbering by the planner.
- **Generated output:** never tracked. Executors work in fresh linked worktrees (ignored legacy `dist`/`node_modules` residue exists in the primary checkout under `packages/commerce/usage` and `packages/ai/models/dist`).
- **Branches:** one `change/<id>-…` per Change, created only at commission. Design targets are `implementation/{ui-foundation,entitlements,development-platform-services,usage,llm-execution}`. No direct-main exception.

## 7. Medium/Low register (nonblocking, durable owners)

| Finding | Owner / when |
| --- | --- |
| LLM-IR-M01/M02/M03, M04, M05, L01 | LLM + Models; M02/M04/M05 assertions in LLM-D01-01 L-G01; M03 at L-G02 promotion |
| AI M01–M07/L01, PR-12 | AI/DEV and consumer owners (pass 04 §6) |
| USG-R01-M01/M02/M03, L01 | USG at C01 / DB measurement before scale / promotion / G03 |
| AUTHZ-M01, AUTHZ-M02, AUTHZ-L01 | first consumer packet; AUTHZ/Usage first integration; dossier maintainer |
| ENT-M01, ENT-M02, ENT-R01-M01 | ENT-D01-01 component proof and closure; legacy retirement owner |
| DEV M01, M02, M03 | DEV grammar/stop independence; CACHE/OBJ bindings; DEV native measurements |
| UI-D01-R01-M01–M03, UI-D01-01-R01-M04, L01 | per UI owner acceptance (G06 held, G02–G05) |
| **P-M01 (new, Medium)** legacy dev-slot tenant migrators fail closed once `0001` exists | DEV/INFRA legacy custody; no retirement without explicit owner ask |
| **P-L01 (new, Low)** Entitlements CONTRACT historical `@offscreen/usage/budgets` rows and dead `../usage/CONTRACT.md` link | ENT-D01-01 closure README/contract reconciliation |
| **P-L02 (new, Low)** ignored stale build residue in primary checkout | executors use fresh worktrees; owner may clean locally at will |

## 8. Owner decisions still required

1. Ratify (or not) LLM-D01 E1 at `e2c486663` per pass 04 (the visual briefing is in the design dossier and pass 04 §§2–6).
2. After the committee: commission each READY Change in the §5 order (separate commissions; no blanket launch).
3. USG G04: accept that main integration makes `0001` reachable through `pnpm dev:migrate` in developer checkouts.
4. DEV: authorize the C-G01 disposable native feasibility fixture when you want object storage, and confirm (or delegate to CACHE) the `cache:*` Redis namespace.
5. Accept planner correction TMP-P01 (Temporal volume at `/home/temporal`) or route it back to design.

## 9. Committee charge

One independent Opus committee, read-only, judges packet readiness (and the LLM packet conditionally on ratification) against the exact candidate commit. Reuse the existing independent passes. Do not reopen ratified architecture without a demonstrated material defect, and do not run separate per-design cycles. Report Critical/High per Change, plus confirmation of §3 (no AUTHZ contradiction), §6 custody and TMP-P01. Medium/Low go into §7 owners without blocking.
