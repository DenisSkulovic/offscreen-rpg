# SP-CMD-01 built-result review

**Verdict:** REVISE, proof correction only (ChatGPT independent built-result review, relayed by the owner, 2026-12-10).
**Reviewed:** candidate `abac59922c1ee8ed163cfdd6f4d722d25e485932`; baseline `9532c7434`; observed `main` `67a1ae6d5`.

No production-code findings. Requirements, transaction order, replay, retry clearance, composition integrity, public exports, retirement and the cohesive private relocations are accepted.

**H01.** The native conflicting-command witness assumed an ordering the contract does not guarantee. Required correction in `command-admission.integration.ts`, with no production change and no new generic fixture machinery:

1. Replace the different-options race with two independently valid server-issued quotes for the same actor, story and command key, one per offered intention; submit both concurrently and assert one admitted, one `operation_conflict`, `ONE_ADMISSION` and the persisted chosen option of the winner.
2. Add a deterministic altered-quote witness: option 1 with the option-0 quote before any receipt → `quote_invalid`, no writes; the valid option-0 command → admitted, `ONE_ADMISSION`; the altered request again → `operation_conflict`, no writes.

Then refresh `main`, keep unrelated drift, and run native `command-admission`, the three-suite native campaign once, Story Play unit tests, typecheck, structure and diff checks. No further substantive review or design cycle; no join until focused proof confirmation.

## Correction receipt

Done as specified; results are in [CHANGE.md](CHANGE.md#results). Both witnesses PASS; unit 418/418, `command-admission` 29/29, three-suite campaign 67/67, typecheck, structure and diff checks PASS on the refresh of `67a1ae6d5`.

## Focused confirmation

**Verdict:** ACCEPT (ChatGPT focused confirmation, relayed by the owner, 2026-12-10). Accepted candidate `abe27d1c6a22d6407488c2272e6ccc153db6c897`; verified `main` `67a1ae6d5`. H01 is closed: both native witnesses establish the required behavior. Command production source is unchanged from the reviewed candidate. No remaining Critical or High findings. Directed: ordinary locked squash join, target structure gate and proportionate merged-tree verification, archive and close; no further review cycle unless material integration drift changes the accepted mechanism.
