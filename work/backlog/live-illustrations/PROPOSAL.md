# Live illustrations | deferred design proposal

**State:** recorded 2026-12-20 at the close of ILL-E1, which built passage illustrations with live generation disabled. **Not selected.** Activation needs an explicit owner selection, provider-spend permission and the qualifications below.

## Intended capability

Passage illustrations generated live by fal (`fal-ai/flux/schnell`) instead of the scripted development generator, funded through Usage exactly as the scripted path is ([Story Play SP-208 to SP-221](../../../packages/domain/story-play/REQUIREMENTS.md), [Images PIX](../../../packages/ai/images/REQUIREMENTS.md)).

## Blockers to activation

- **Settlement evidence.** fal reports no per-request billed amount, so a live job settles `unknown` and is never published; an estimate is never reported as a charge. Needs supplier-reported cost, units times a published tariff accepted as evidence, or invoice reconciliation (an owner decision about Usage evidence kinds).
- **Stored-byte deletion.** Erasure removes illustration records but object storage has no delete, so stored images remain ([privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md)).
- **Provider-side privacy.** Every submission asks for private output (`initial_acl` default `forbid`, one-hour expiry); whether the shared endpoint honors it needs one authorized live call. A privacy review of sending passage text to fal.
- **Spend permission** for live calls.

## Hardening gaps

- Cancelling a job at its deadline so a queued job is not billed.
- An `unknown` submission with no request id cannot be looked up at fal; its hold needs an operator rule.
- Content moderation beyond fal's safety checker.
- Concurrency limits for live jobs beyond Usage's live restriction.

## Open option

The funded image job (about 1,000 lines of Story Play's illustration feature) could move into `@offscreen/model-execution` once that package is on main. Reviewed 2026-12-20 and not chosen: every step needs a story check in the same finance transaction, so a split needs five hooks under locks and gives up the database-enforced one-live-illustration-per-passage rule. Revisit when a second funded image consumer is specified.
