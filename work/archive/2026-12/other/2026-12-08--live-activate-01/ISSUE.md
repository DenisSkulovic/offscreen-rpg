# LIVE-ACTIVATE-01 | Integrated local activation

**State: SOURCE JOINED — ACCEPTANCE PENDING.** Compact direct Change. Owner accepted source join 2026-12-08. Joined `main` at `d23a8796c7694a792705339b8ff52a9aa336b774`. Baseline `d2f043c4873e0aa5a656dcfe39886fa784f38f16`. Candidate chain through `51764ca4c` on `change/live-activate-01`.

## Authority

| Item               | Value                                                                                                          |
| ------------------ | -------------------------------------------------------------------------------------------------------------- |
| Owner commission   | LIVE-ACTIVATE-01 integrated local activation under LOCAL-LIVE-CANDIDATE                                        |
| Ratified design    | [LOCAL-LIVE-CANDIDATE.md](../2026-12-10--first-playable/durable-agent-execution/LOCAL-LIVE-CANDIDATE.md) §§1–2 |
| Integration target | `main` (squash-joined; merge commit recorded in [PROOF.md](VERIFICATION.md))                                   |

## Outcome

- Operator commands: `pnpm dev:play activate-live-lane`, `pnpm dev:play grant-mission-permission`
- Independent sponsorship and permission expiry validation; short-lived permissions allowed
- Disposable PostgreSQL 18 qualification via `scripts/run-live-activate-qualification.sh` (no owner DB)
- Temporary live spending fence removed (`live-admission.ts` deleted; permission and lane checks unchanged)
- Native qualification of T0 admission and provider-free T1 reserve / T2 authorize (see PROOF boundary)

## Exclusions (unchanged by join)

- Operational activation on the owner database (lane resume, permission grant, allowance increase)
- Real transport exchange (HTTP/SDK send to supplier)
- Supplier financial finality and paid diagnostic readiness

## Proof

[PROOF.md](VERIFICATION.md)
