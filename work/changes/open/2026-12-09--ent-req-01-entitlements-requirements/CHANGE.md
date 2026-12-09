# ENT-REQ-01 | Entitlements requirement set

**State:** candidate published for independent review on `change/ent-req-01-entitlements-requirements`; not joined.
**Kind:** documentation.
**Approval and owner:** commissioned 2026-12-09 by the owner through the coordinating ChatGPT session as a bounded requirements-first consolidation. Executor: Claude Code (Sonnet). Base: `main` `69e2bc0e2`. The planner observed `9746cfb4b`; the intervening commits are CP-SIMP-01 records, outside every file touched here.
**Planner admission:** compact direct work; this file alone. Pre-join review: ChatGPT's independent review.

> **Current-source map:** [Entitlements README](../../../../packages/commerce/entitlements/README.md).
> **Primary governing heading:** [Entitlements requirements](../../../../packages/commerce/entitlements/CONTRACT.md). Cross-package owner: the [spending contract](../../../../docs/technical/platform/spending-and-entitlements.md).
> **Known trap:** reading `admitSponsoredFunding` as proof of capability entitlement. It checks the shape of a Usage rule.
> **Scope/permission:** documentation only. No production source, schema, test, configuration or tooling change. No provider call.

## Outcome

One compact requirement set, in the standard headings, replaces the superseded composite-allocation contract. The README becomes an accurate source map. After this Change a reader can infer correctly:

- what eligibility requires and refuses;
- that operation grants are excluded;
- what the current sponsored path actually checks;
- what is built, not built or unresolved;
- which historical obligations still bind.

## T01 findings: factual verification

1. **Consumer census.** The census ran `git grep` over `apps packages tools scripts infra` for:
   - the workspace name;
   - each subpath;
   - every exported symbol of the five modules.

   Results:
   - **Only production consumer:** `packages/domain/story-play/src/writing/usage.ts:3`, which imports `admitSponsoredFunding`. The only declaring manifest is `packages/domain/story-play/package.json:60`.
   - **No consumer:** `resolveEligibility`, `SPONSORED_RULE_KEY`, and all 33 exports of `policy`, `resolution` and `dispatch-authority` have none outside the package.
   - **Other references, none of them imports:**
     - `eslint.config.mjs:365`, a lint scope;
     - the module graph's `sql-free` rule;
     - Markdown;
     - archived build evidence.

2. **Sponsorship behavior.** Story Play passes the constant `effective: { fundingMode: 'sponsored' }` (`usage.ts:156`) and `money.accountRules` from Usage's `discoverMonetaryPolicy` (`packages/commerce/usage/src/composition/admission.ts:70`).
   - In effect, the check is: exactly one unselected lifetime `sponsored-lifetime` rule exists in the current account policy.
   - No account grant or eligibility is read.
   - The rule key is also defined in `usage/src/account-administration.ts:45` and `usage/src/composition/expense-read.ts:94`, and in local provisioning scripts.
3. **Persistence.** No current migration defines an entitlement, grant or legacy Storyteller policy table. The allowance lives in Usage's `usage_policy_revision.rules`.
   - The legacy row parsers describe tables removed by the DB-RESET-01 baseline (`49ce74fce`, 2026-12-03).
   - Rows in databases deployed before that reset are uninventoried. That uncertainty belongs to the historical liability gate, not to a current dependency.
4. **Sponsorship policy.** The latest authorized ordinary policy is the account-shared, nonrenewing `sponsored-lifetime` allowance (owner decision 2026-12-07; [Usage requirements](../../../../packages/commerce/usage/REQUIREMENTS.md)). Older story-scope budgets and live mission-permission spending are retired compatibility, owned by Usage's requirement set. This Change states only the Entitlements side: money belongs to the platform and the account, never to a story.
5. **Collisions.**
   - No open Change, Design or worktree owns `packages/commerce/entitlements`.
   - Other branches touched the affected files, all already joined: DEV-05A, DEV-07F batches 2/3, DEV-WATCH-01, GAME-OBS-06B/07A, USG-REQ-01 and RH-03.
   - Two local-only branches from 2026-12-08 (`change/repo-tools-cleanup`, `change/retire-dev-cluster`) repair links in these files. They are not admitted work.
6. **Footprint.**
   - **Production:** 1,170 lines, of which 647 are legacy.
   - **Unit tests:** 1,036 lines, of which 298 cover legacy `policy` and `resolution`; `dispatch-authority` has no tests.

## Planned specification and implementation delta | planned-impact.v1

| Plane     | Selected authority and exact change/no-op                                                                                                                                                                                                                                                                                         | Related documents/maps to inspect                                                                                          | Evidence/decision                                    |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Product   | unchanged: `docs/product/admin/commercial-and-trust.md` already separates entitlement, funding, usage and payment, and states that the account owns the allowance                                                                                                                                                                 | —                                                                                                                          | no inaccurate statement found                        |
| Technical | changed: `packages/commerce/entitlements/CONTRACT.md` rewritten as the requirement set; `spending-and-entitlements.md#selected-authority-and-dispatch-boundary` corrects evaluator status and states the sponsored path; `verification-programmes.md#authorization-and-eligibility-integration-obligations` corrects build status | Usage `REQUIREMENTS.md` (linked, unchanged)                                                                                | ENT-D01 E1, owner decision 2026-12-07, source census |
| Code      | unchanged: no executable modification authorized; negative: nothing claims eligibility is integrated or grants are persisted                                                                                                                                                                                                      | README source map                                                                                                          | census above                                         |
| Related   | changed: Entitlements `README.md`; `work/designs/open/entitlements/README.md` (status, consumer, anchor)                                                                                                                                                                                                                          | inbound anchor `#selected-pure-account-eligibility-ent-d01-e1` (4 links: 3 retargeted, 1 pinned to a blob and still valid) | `docs:links`                                         |

## Before/after claim mapping

| Former CONTRACT section                                                 | Protected meaning                                                                                                                                                                    | Now held by                                                                                                                            |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Header (composite allocation E1)                                        | selected status; not proof of implementation                                                                                                                                         | Standing paragraph and provenance link to blob `9746cfb4b`                                                                             |
| Selected pure account eligibility (ENT-D01 E1)                          | positive authority, conjunctive narrowing, empty ≠ missing, fail closed, explicit time, expiry at equality, provenance, operation-grant exclusion, legacy host time is not authority | Required behavior: account eligibility, operation-bound grants and legacy; Invariants                                                  |
| M01/M02, G-ENT-01/02 paragraph                                          | legacy census before replacement; no duplicate counters; unsupported quantitative restriction refuses                                                                                | Invariants: legacy retirement; Required behavior: shared nonfinancial admission; README known gaps linking G-ENT-01/02                 |
| Separate facts, valuation, entitlement, allocation, funding             | the authorities are distinct; an allowance cannot unlock a capability; sponsored predicate                                                                                           | Invariants: permission is not funding; Required behavior: sponsored-allowance check; Not required (Usage, Models)                      |
| Long-term modalities paragraph                                          | no capability admitted because it can be represented                                                                                                                                 | Not required: other modalities                                                                                                         |
| Selected E1 seam; scope authority (H01); metric registry; resolved plan | budget scopes, story snapshots, pointer CAS, retirement tombstones, plan hashing                                                                                                     | retired Usage mechanism; money now in Usage `REQUIREMENTS.md`; story money scope retired (Invariants: monetary scope); provenance link |
| Atomic composition and historical conservation                          | no reset, unknown is not zero, original attribution, changed definition refused                                                                                                      | Invariants: historical conservation; Usage money invariants                                                                            |
| Business extension points                                               | credits, payments and funding separate; no automatic switch; platform limits survive offers                                                                                          | spending contract distinct authorities; `commercial-and-trust.md`; Not required                                                        |

## Semantic witnesses (T04)

Each case below is forbidden by the stated text. These are reconciliation checks, not executable tests.

| Case                                                        | Refused by                                                                                                            |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Missing or stale eligibility authority                      | Required behavior: failing closed and missing authority; Invariants: fail closed                                      |
| Restriction widening permission                             | Required behavior: restrictions narrow; Invariants: narrowing only                                                    |
| Wrong beneficiary or resource                               | Required behavior: eligible (exact grant) and failing closed (snapshot of another subject); Invariants: exact binding |
| Expired or revoked authority admitting a new effect         | Required behavior: eligible (expiry at equality); Invariants: expiry and revocation                                   |
| Operation-grant authority                                   | Required behavior: operation-bound grants are excluded                                                                |
| Missing or ambiguous sponsored allowance                    | Required behavior: sponsored-allowance check (`sponsored_rule_missing`, `sponsored_rule_ambiguous`)                   |
| Funding treated as permission, or the reverse               | Invariants: permission is not funding                                                                                 |
| Usage reset or liability erased on a grant or policy change | Invariants: historical conservation, expiry and revocation                                                            |
| Legacy retired without a consumer census or custody         | Invariants: legacy retirement                                                                                         |

## Replaced code and footprint

Replaces nothing executable.

| Lines                          | Expected added | Expected removed | Actual added                                                   | Actual removed                                                                      |
| ------------------------------ | -------------- | ---------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Product code, config and tests | 0              | 0                | 0                                                              | 0                                                                                   |
| Documentation                  | ~250           | ~80              | 338 lines (CONTRACT 159, README 56, this record 118, others 5) | 74 lines; CONTRACT shrinks from 3,048 to 1,768 words (its old lines were very long) |

## Acceptance and handoff

- **Verification:** prettier on the touched files PASS; `pnpm docs:orphans` PASS (90 reachable, 0 orphaned); `pnpm check:structure` PASS against `69e2bc0e2`; `pnpm docs:links` reports 9 warnings, all the pre-existing untracked `docs/Denis_stuff_dont_delete` target, none in a touched file; `@offscreen/entitlements` unit tests 102/102 as a behavior anchor for the restated eligibility and sponsorship semantics (source unchanged).
- **Open owner decision:** whether sponsored gameplay must also require capability eligibility from persisted grants, and who issues them (CONTRACT Needs clarification).
- **Simplification lead (observation, not commissioned):** retire the three legacy subpaths and their 298 test lines once the retirement invariant's custody condition is settled. The sponsored predicate could also move to, or be shared with, Usage's existing rule-key owner, since its funding-mode argument is constant at the sole consumer.

## Reconciliation ledger

| Affected selected claim/heading                                                    | Authority           | Target delta                                                         | Source delta & inspected SHA           | Status/evidence tier | Negative proof              | Map/link update           |
| ---------------------------------------------------------------------------------- | ------------------- | -------------------------------------------------------------------- | -------------------------------------- | -------------------- | --------------------------- | ------------------------- |
| `entitlements/CONTRACT.md`                                                         | technical (package) | changed: requirement-set headings; historical contract by provenance | no source change; source @ `9746cfb4b` | reviewed (author)    | witnesses above             | inbound anchor retargeted |
| `entitlements/README.md`                                                           | source map          | changed: exports, consumers, persistence, gaps, footprint            | source @ `9746cfb4b`                   | source-observed      | no gap stated as fixed      | linked from CONTRACT      |
| `spending-and-entitlements.md#selected-authority-and-dispatch-boundary`            | technical           | changed: evaluator status; sponsored path; open question             | source @ `9746cfb4b`                   | source-observed      | remaining wording unchanged | anchor kept               |
| `verification-programmes.md#authorization-and-eligibility-integration-obligations` | technical           | changed: built status, integration not proven                        | none                                   | reviewed             | gate rows unchanged         | anchor kept               |
| `work/designs/open/entitlements/README.md`                                         | design record       | changed: standing, consumer statement, link                          | none                                   | reviewed             | ratification unchanged      | —                         |
| `commercial-and-trust.md`                                                          | product             | unchanged                                                            | none                                   | reviewed             | —                           | —                         |
| `packages/commerce/README.md` line 34                                              | family index        | unchanged (outside scope); omits the root export                     | none                                   | reported             | —                           | —                         |
