# LIVE-LANE-01 | Immutable financial lane identity and protected activation

**State: IMPLEMENTED — ACCEPTANCE PENDING.** Compact direct Change. Independent built-source review outstanding (owner-assigned to ChatGPT). Not merged to `main`. No live expenditure or funded activation.

## Authority

| Item | Value |
| --- | --- |
| Owner commission | Provider-free construction of the local paid activation lane successor; record ratification and commission in repository lifecycle; no live expenditure (Cursor commission 2026-12-08). |
| Ratified design | `a9f83aed8b154e122e3866c712308a86c10155a0` — [LOCAL-LIVE-CANDIDATE.md](../../../../designs/open/durable-agent-execution/LOCAL-LIVE-CANDIDATE.md) §1 (financial lane and authority; LL-H02 route digest field only as scoped). |
| Baseline inspected | `29f3df994016cc226d6988b3b78a7fef1673167c` |
| Branch | `change/live-lane-01` |
| Worktree | `/home/dskul/projects/offscreen-rpg-live-lane-01` |
| Integration target | `main` (join withheld until review and owner acceptance). |
| Published candidate | `39265cb99698db96fcaf5e55178f9b54eb7e8680` on `origin/change/live-lane-01`. |

## Outcome

Immutable `usage_lane.transport` (`scripted` \| `live`) distinct from enabled `mode` (`disabled`, `synthetic_only`, `live_enabled` with composite CHECK). Migration `0014_clammy_wonder_man.sql` backfills existing rows to `scripted` without a column default. Protected operator commands accept optional explicit transport on create/resume (omission means scripted at execution only; canonical digests unchanged). Live route approvals require `priceDigest`; live configure changes disable the lane. Trusted composition carries required transport through T0–T2; live admission fails closed in `live-admission.ts` until **LIVE-AUTH-01** removes the fence. Live T0 refuses a second open operation on the same lane after lane checks. Story Play remains explicitly `scripted` only.

## Exclusions (successor ownership)

- **LIVE-AUTH-01** — spending permission schema and runtime association on operations.
- **LIVE-PRICE-01** — Story Play route configuration and native pricing widening for operator digest input.
- Admin account-policy publication extraction; USG E2 multi-operation redesign; provider requests; production migration on owner database.

## Proof

[PROOF.md](PROOF.md)

## Review

Independent diff / built-source review: **NOT RUN** in-repo; **outstanding** per owner direction for ChatGPT at published candidate SHA after branch push.