# Design review 03 | USG-D02 Usage metering (re-review by impact, second round)

**Verdict: Approved with conditions.**

| Item       | Value                                                                                                                         |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Role       | Independent design reviewer (read-only)                                                                                       |
| Date       | 2026-12-19                                                                                                                    |
| Repository | /home/dskul/projects/offscreen-rpg                                                                                            |
| Baseline   | main a8bd45047                                                                                                                |
| Branch     | design/usg-metering                                                                                                           |
| Candidate  | 42dd2de4e                                                                                                                     |
| Previous   | design-review-01 (65e6dfe04, Changes requested), design-review-02 (fa5e386c8, Approved with conditions; text fixes ad02a3d2e) |
| Proposal   | work/open/usage-metering/PROPOSAL.md (read in /home/dskul/projects/offscreen-rpg-usg-metering)                                |
| Scope      | Only the sections affected by the owner's second-round decisions D1 to D3 and corrections 1 to 3, plus regressions            |

I read the proposal text as it stood at 42dd2de4e. I did not run the diff, so I cannot confirm the file is byte-identical to that SHA. The integrator must check this when committing. I spot-checked Models and Worker source (named below). Runtime behavior is not exercised. Unaffected decisions are not reopened.

Integrator check (2026-12-19): the worktree HEAD was `42dd2de4e` with no uncommitted changes when this verdict was delivered, so the reviewed file is the candidate's.

## Dispositions

| Item                                                                             | Disposition                                                                                                                      | Evidence                 |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| R02 conditions C1, C2 and the Lows                                               | Carried forward as stated in the proposal (R02-M01 and L01 to L03 are applied in text). C2 stays a construction acceptance item. | Lines 100, 137, 234, 304 |
| D3: five-scope model, CHECK and matching                                         | **Sound**                                                                                                                        | See below                |
| Correction 2: meter-count arithmetic                                             | **Correct**                                                                                                                      | See below                |
| D2: limit identity, reactivation                                                 | **Sound**                                                                                                                        | See below                |
| Correction 1: supplier owned by Models transport, Worker startup check, API path | **Sound for live, with R03-M02**                                                                                                 | See below                |
| Correction 3: `readAccountSpending`                                              | **Sound, with advice**                                                                                                           | See below                |
| D1: migration provenance rule                                                    | **Fail-closed and acceptable, with R03-M01**                                                                                     | See below                |
| Matrix rows                                                                      | Adequate, with R03-L01                                                                                                           | See below                |

### Five scopes, CHECK and matching

- The shape CHECK is "item ⇒ source and provider".
- That admits exactly `()`, `(s)`, `(p)`, `(s,p)` and `(s,p,i)`.
- It rejects `(s,i)`, `(p,i)` and `(i)`.
- A route belongs to exactly five scopes, so the 10 meters per allocation (5 × platform and account) is correct.
- The unique key with NULLS NOT DISTINCT keeps `(p)` and `(s)` rows distinct.
- Applicable-limit matching by meter key, in step 4, is consistent with the settlement rule "limit scope is one of the allocation's five scopes".

### Meter-count arithmetic

- Per payer, the distinct keys are at most 1 + 4n. That is 33 for n = 8, 66 in total, and 10 for the single-route case.
- The workload section's reads (≤ 66 meters, ≤ 64 limits) and writes (10 meters and 10 meter days per allocation movement) match this.
- The construction acceptance already measures the worst case.

### Limit identity and reactivation

- One non-partial unique row per identity is a simple, correct reading of D2.
- Reactivation keeps the same limit id, so the window and the `usage_operation_window` attribution survive. An unexpired window applies again with its recorded settled money.
- `limit_bound` applies on reactivation.
- Operations admitted while the limit was retired are not counted under it, and their held money still counts through the meter. This is stated explicitly, so it is a visible semantic and not a hidden bypass.
- The matrix covers retire and re-set inside an unexpired window, re-set after expiry, and the 33rd limit on reactivation.
- Retired limits' windows still receive settlements of already-attributed operations, so no reconciliation exception is needed.

### Supplier ownership

I checked source: Worker `apps/worker/src/roles/story-play.ts` builds live invokers from `liveTransport()` and scripted ones from `scriptedTransport()`. The transport is therefore determined by the mode. A startup check of "route supplier equals that mode's transport supplier" is feasible and meaningful for the live mode, where the Models constant `openrouter` is independent of the shared configuration.

API path:

- The API composes no transport and uses the configured supplier for admission.
- If the API is wrong and the Worker right, the reservation is `route_mismatch`, nothing is sent, and the operation ends unsent. That is safe and, at worst, a configuration fault.
- If both are wrong, the Worker refuses to start.
- The earlier bypass (two processes agreeing on a wrong supplier) is closed for live.

### Spending read

- A separate keyset-paginated read of at most 100 meters, with `readAccountUsage` bounded by the limit bound, meets owner correction 3.
- The matrix has a 250-scope paging case.

## New findings

### USG-D02-R03-M01 | Medium | The D1 provenance rule rests on a private alias map that is not provenance

- Step 3 treats a live attempt as supported when its recorded provider appears in `VERIFIED_PROVIDER_NAMES` (`packages/ai/models/src/execution/openrouter-generation.ts:17`) and its item looks like `vendor/model`.
- That constant is not exported. It is a display-name alias map ("route provider slugs whose record names differ"), today `{ openai: 'OpenAI' }`. It lists no more than hosts whose record name differs from their id.
- Consequences:
  - A genuine OpenRouter row with any other upstream host (for example any provider slug without an alias) would stop the migration. This is fail-closed and consistent with the owner condition, but the rule is not a statement of provenance.
  - A SQL migration cannot import a Models constant. The set must be frozen inside the migration, and drift from Models must not matter.
  - The `vendor/model` slug form is weak evidence.
- Required text at baseline:
  - state the migration's own frozen list or predicate;
  - say that it is what local developer data used;
  - say that unsupported rows are resolved by the operator through an explicit mapping before the migration applies.
- Do not cite `VERIFIED_PROVIDER_NAMES` as evidence. It does not block the design: the migration is local-only, fail-closed and listed in the briefing.

### USG-D02-R03-M02 | Medium | The scripted transport's supplier is read from the same route configuration, so the startup check is trivial for scripted

- For the live mode, `openrouter` is a Models constant, so the Worker check is meaningful.
- For scripted, the proposal gives the transport "the `supplier` of its configuration", and the Worker builds the scripted transport from the same `WRITER_ROUTES.scripted` entry. The check then compares a value with itself.
- Consequence: a scripted route configured with supplier `openrouter` passes. The effect-uniqueness key is global across modes. A scripted id could then collide with a live generation id of the same value and raise `effect_conflict`. The claim "a scripted id can never collide with a live charge" depends on configuration. Mode isolation of meters still holds.
- Fix at baseline: either make the scripted transport's supplier a Models constant or reject the live supplier for a scripted transport. Or state that the claim holds only under correct configuration. The risk is small, since scripted ids are not OpenRouter ids.

### USG-D02-R03-L01 | Low | Matrix gaps

- No row for the new MOD statement (the transport reports its supplier). Add one.
- No negative cases for invalid scope shapes (`(p,i)`, an item without a source).
- No case for the reactivation version and replay rules. The proposal says "next version, recorded" but not what `expectedVersion` a reactivation requires.
- The 250-scope paging case should include null-bearing keys (`(p)` and `(s)` scopes sort before items with nulls first). Row comparison with NULL is not valid, and the default btree order is nulls last, so an explicit ordering or index is needed.

### USG-D02-R03-L02 | Low | Text

- Line 87 has a stray "; It no longer sums attempts".
- The Worker supplier check should live in a package function and not in the thin composition root, per the architecture laws. Say so in the Story Play statement.

## Conditions

1. **At baseline:** resolve R03-M01 and R03-M02 in the requirement sets and the migration description, and apply the Lows.
2. **At construction acceptance:** the carried-over C2 (lock-order and midnight cases, reconciliation including `usage_operation_window`, USG-49 measurement) is unchanged.

No Critical or High finding remains in scope. Neither condition changes a permission, contract or transaction decision, and neither needs the owner.

## Deferred advice

- Revisit the 32-limit and 8-allocation bounds after the USG-49 measurement.
- A limit reactivated after a retirement does not count the spend made during the retirement. This is stated and operator-only, and it is worth a line in the operator documentation.

## Next

The baseline approval is the owner's. A further design review is needed only if the attribution mechanism, the supplier ownership or the limit-identity rule changes materially.
