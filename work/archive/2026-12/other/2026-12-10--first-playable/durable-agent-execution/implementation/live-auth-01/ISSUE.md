# LIVE-AUTH-01 | Local sponsorship and single-use mission authority

**State: SOURCE JOINED — ACCEPTANCE PENDING.** Compact direct Change. Owner-authorized squash join to `main` 2026-12-08. Joined revision `4cd9f4efa` (candidate `0dbb20c17` on `change/live-auth-01`). Baseline `0d1016e9d8c63ed85dfd2ce38476587ee148df4d`. Independent built-source review and repository qualification NOT RUN. No live expenditure, operational activation, or fence removal.

## Authority

| Item               | Value                                                                                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| Owner commission   | Provider-free LIVE-AUTH-01 construction (Cursor 2026-12-08).                                              |
| Ratified design    | `a9f83aed8b154e122e3866c712308a86c10155a0` — [LOCAL-LIVE-CANDIDATE.md](../../LOCAL-LIVE-CANDIDATE.md) §2. |
| Baseline inspected | `0d1016e9d8c63ed85dfd2ce38476587ee148df4d`                                                                |
| Branch             | `change/live-auth-01` (joined; retained)                                                                  |
| Joined revision    | `main` `4cd9f4efa6`                                                                                       |
| Integration target | `main`                                                                                                    |

## Outcome

Nullable immutable `live_permission_id`, `live_permission_digest` and `live_mission_key` on `usage_operation` with all-null-or-all-present shape and `(live_permission_id, purpose)` uniqueness. Admission digests omit the association for historical scripted operations. Finance-lock permission consumption on T0 with opening reuse against cleared initialization; authority drift checks on association at T0/T1/T2. Local `.env.play.authorization.json` / `STORY_LIVE_AUTHORIZATION` for development-poc live transport only; Story Play binds mission facts from verified commands. `live-admission.ts` fence retained (`liveSpendingAuthorityReady()` false).

## Exclusions

- **LIVE-EVIDENCE-01** — provider evidence, generate-step binding/settle, receipt worker composition.
- Joint activation removing `live-admission.ts` and full live T0/T1/T2 qualification.
- Admin allowance semantics; production entitlement persistence.

## Proof

[PROOF.md](VERIFICATION.md)
