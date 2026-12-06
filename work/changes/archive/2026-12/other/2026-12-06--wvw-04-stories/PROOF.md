# WVW-04 | Proof

All NOT RUN at planning.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | Package build, typecheck and test; module-graph shows no new violation; db-migrations and db tests |
| Stories invariants native | Group acceptance | T03 cases on a disposable cluster, run serially |
| AUTHZ-Q1 (participant part) | Same | A removed participant is refused by `requireCurrentParticipant`; exercised again through the WVW-07 fence |

## Result (2026-12-06)

| Gate | Result |
| --- | --- |
| G01 source | Build 19/19, unit PASS (stories 19, db-migrations, db, storyteller, document-collections), `check:history` valid, `check:schema` ok |
| Stories invariants native | 19/19: atomic creation and rollback, caller-owned transaction composition and external rollback, late refusal, concurrent identical and divergent creation, replay after retire/revoke, CAS race, adoption vs revoke, carried-forward reference, mismatched profile/revision FK, participant fence with a real lock wait, last admin, premise round-trip (escapes, astral, NUL, 24,000 and 24,001 units) |
| AUTHZ-Q1 participant part | Removed participant refused (native); WVW-07 fence use NOT RUN |
| Independent diff review | No Critical/High; Medium (NUL and lone surrogates in key and actor id) fixed in 3ed45bed5 |
