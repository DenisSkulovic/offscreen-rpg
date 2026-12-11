# LIVE-FINALITY-01 | OpenRouter operational settlement

**State: SOURCE JOINED — ACCEPTANCE PENDING.** Compact direct Change. Owner-authorized squash join 2026-12-08. **Candidate-bound ACCEPT** at `47af732e853907fef3670613366f96678941f037` on `change/live-finality-01-openrouter-settlement` (focused corrective source review PASS; H01–H03 resolved). Joined `main` at `447715b5f7e36918e2ca63f11721ad64b2fa7a98`. Baseline `50153e81c374e9d0869aa87a375f1cf3829d7ef4`.

Qualify OpenRouter generation metadata as operationally final for non-BYOK routes; bind final-charge authentication to the qualified supplier receipt and complete T1 exchange binding; preserve Usage discrepancy, hold and reconcile semantics. Scripted lanes unchanged.

## Authority

| Item               | Value                                                                                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| Owner commission   | LIVE-FINALITY-01 OpenRouter operational settlement under LOCAL-LIVE-CANDIDATE                             |
| Ratified design    | [LOCAL-LIVE-CANDIDATE.md](../../../../../../designs/open/durable-agent-execution/LOCAL-LIVE-CANDIDATE.md) |
| Integration target | `main` (squash-joined; merge commit in [PROOF.md](VERIFICATION.md))                                       |
| Accepted candidate | `47af732e853907fef3670613366f96678941f037`                                                                |

## Scope

- T01 qualified supplier receipt in `@offscreen/models/execution`
- T02 financial evidence in Story Play `generate-step`, `binding`, `settle` and live exchange receipt
- T03 provider-free transport-to-settlement integration proof
- T04 protected local reconciliation command preparation (dry-run default; no owner DB mutation in qualification)

## Exclusions (unchanged by join)

- Owner database reconciliation, permission rotation or supplier generation
- Actual live operational qualification on the owner database
- Full repository architectural acceptance

## Out of scope

- Live spending activation beyond joined source, architecture reopening, unrelated cleanup.
