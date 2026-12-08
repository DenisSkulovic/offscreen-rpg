# LIVE-ACTIVATE-01 | Integrated local activation

**State: IMPLEMENTED — ACCEPTANCE PENDING.** Compact direct Change. Baseline `d2f043c4873e0aa5a656dcfe39886fa784f38f16`. Branch `change/live-activate-01`.

## Authority

| Item | Value |
| --- | --- |
| Owner commission | LIVE-ACTIVATE-01 integrated local activation under LOCAL-LIVE-CANDIDATE |
| Ratified design | [LOCAL-LIVE-CANDIDATE.md](../../../../designs/open/durable-agent-execution/LOCAL-LIVE-CANDIDATE.md) §§1–2 |
| Integration target | `main` (candidate SHA published on branch; not joined until owner accepts proof) |

## Outcome

- Operator commands: `pnpm dev:play activate-live-lane`, `pnpm dev:play grant-mission-permission`
- Independent sponsorship and permission expiry validation; short-lived permissions allowed
- Disposable PostgreSQL 18 qualification via `scripts/run-live-activate-qualification.sh` (no owner DB)
- Temporary live spending fence removed (`live-admission.ts` deleted; permission and lane checks unchanged)
- T1/T2 provider-free dispatch qualification (reserve, authorize, duplicate refusal, unresolved custody without supplier finality)

## Exclusions

- Actual provider requests, positive allowance, owner database mutation
- Supplier finality / paid diagnostic readiness

## Proof

[PROOF.md](PROOF.md)