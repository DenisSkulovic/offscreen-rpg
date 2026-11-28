# DBF-E1-02 | API resource custody

**Standing:** READY per [review 02](../READINESS-REVIEW-02.md) at `a81a3ea9a72ea0bfdf72030ec2c51ccae6c46153`; DBF-E1-IR-H01 CLOSED. No commission. **Base:** main `b48af7e64ed8d9c818386db034c4b6cafabd244e`; target `implementation/database-foundation`. [Group](../README.md), [source map](../SOURCE-MAP.md#02-api).

**Outcome:** close DB on every failed startup after allocation; close returned cache/app and any partially acquired story LISTEN hub without replacing the original failure. Hub close stops reconnects/SSE, waits for its in-flight acquisition and rejects on any unresolved owned disposal failure, including failure while the published client reference is null. Preserve existing normal Nest shutdown and API auth, cache, story, HTTP and document behavior. No new generic lifecycle framework, public API, credential or provider changes. Own only named API files. Hub connection is additional to pool; capacity decision remains G2.

[TASKS](TASKS.md), [contract](EXECUTION.md), [proof](PROOF.md). T01 → T02 → T03 serial in one worktree. Parent runs focused offline tests, no real PostgreSQL/Redis/Temporal. No main merge; archive and join after assigned source gates. This is acquired-resource cleanup, not a promise to cancel all legacy direct SQL/HTTP work or handle OS kill.
