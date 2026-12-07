# USG-D01 E2 | Dispatch fixture correction

- Baseline: `8049a32d5e310d30864794fae2ccbf437e3e04bc`; investigation only, no product mutation or provider authority.
- Owner PG18.7 console: initialization and 32 open/reserve checks passed, race aborted at 0/16 on ambiguous `acct`; failed receipt `/tmp/usg-e2-dispatch-receipt-762e06587e8c.json` not yet supplied.
- Corrected variable name and strengthened rollback discriminator. Python syntax checked; native rerun NOT RUN. No architecture result from aborted race; prior accounting evidence unaffected.
