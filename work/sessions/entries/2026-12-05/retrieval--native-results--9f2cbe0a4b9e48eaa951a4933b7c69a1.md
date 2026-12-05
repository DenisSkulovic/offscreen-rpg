# RET-D01 | Native results and lexical baseline candidate

- Owner supplied native terminal receipt, tested `main` `d114e773538b49d97a78ccb561529c0210c1d8f6`, verified published same HEAD and specimen blob `5d083652b2c09d67fef59fa232321381b8bdde90`. PostgreSQL 18.7, 46/46 PASS, owned container removed. Author did not rerun native SQL; local dirty state not independently observable.
- See [checkpoint 03](../../../designs/open/retrieval/E1-NATIVE-RESULTS.md) and complete receipt. Whole FTS GIN + escaped literal LIKE/trigram preferred as initial baseline; distinguish document/passage semantics and exact phrase fallback. Passage/semantic evolution remains open. No new package/service/worker by default.
- Modest 32-body insertion cost supports investigating synchronous projection in publication; no real commit/lock or 256-doc batch proof. Fresh AUTHZ and launched Delegation offers align scope and evidence handoff. No canonical policy change or acknowledgment inferred.
- Remaining: real owner/role/authority and publication proof, NUL policy, held-out relevance, workbench overlay, context caps, independent defense and owner ratification. No runtime, spend or deployment commission.
