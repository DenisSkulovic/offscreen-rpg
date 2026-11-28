# DBF-E1-03 | Game Authority startup and drain custody

**Standing:** READY per [review 01](../READINESS-REVIEW-01.md), preserved by [review 02](../READINESS-REVIEW-02.md). No commission. **Base:** main `b48af7e64ed8d9c818386db034c4b6cafabd244e`; target `implementation/database-foundation`. [Group](../README.md), [source map](../SOURCE-MAP.md#03-game-authority).

**Outcome:** no acquired DB stranded on startup rejection; one handled shutdown promise, server stop and admitted physical work settlement before pool close. A response timeout is not SQL cancellation. Preserve all public APIs, authorization, routes, timeout/error mappings, Writer and durable command behavior. Own only named Game Authority files; no changes to DB, Worker, protocol or domain seams. No provider or live operations.

[TASKS](TASKS.md), [contract](EXECUTION.md), [proof](PROOF.md). T01 → T02 → T03. Local fake seam/ephemeral loopback server, no shared port. Source join after assigned offline gate; no main merge. Does not assert bounded latency for nonsettling work or OS termination.
