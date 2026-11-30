# IF-E1-10 | assigned proof

Checkpoint, not accepted. Explicit pre-merge review is required. This Change is not joined.

Corrective commission R01–R03 on `change/if-e1-10-settlement-claims`.

Command:

`pnpm exec turbo run build --filter=@offscreen/story-engine... --filter=@offscreen/usage-custody... && pnpm --filter @offscreen/usage-custody test`

Result: exit 0, 98 pass / 0 fail. The usage-custody suite includes the dispatch regression tests.

First-charge fixture, before → after `finishAttempt`:

- operation actual money 0 → 2400
- operation pending money 19815 → 0
- operation unallocated money 19815 → 37230
- operation request actual stays 1
- account and run reserved 39630 → 37230
- account and run settled 0 → 2400
- request window actual 0 → 1, pending 1 → 0
- money windows actual 0 → 2400, pending 19815 → 0

The same observation replayed on that state adds no writes. Known-invalid content debits 2400 once and does not deliver. Missing metering leaves pending 19815 and marks the operation, attempt, funding, and lane stopped/uncertain. Overrun records 20000 and does not deliver. A charged-failure duplicate returns the stored failure with no new writes. A crossed namespace refuses with zero writes. A conflicting external claim keeps the original owner and stops funding.

Limitations: the settlement transaction double applies awaited in-memory updates and counts them. It does not prove PostgreSQL locking, SQL predicates, constraints, or rollback. Actual SQL uniqueness, rollback, and lost-ack proof remain IF-E1-16 and NOT RUN. No Temporal startup, provider request, credential use, deployment, or funded activation.

Plan entry `reservedQuantity` remains the operation envelope. The attempt allocation hold must be within that envelope, and at settlement the window pending quantity must equal the attempt hold. Those two quantities are not required to be equal to each other.
