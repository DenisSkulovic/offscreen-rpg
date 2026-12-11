# OPENROUTER-METADATA-RETRY | Transient generation metadata lookup

**State: CANDIDATE — REVIEW PENDING.** Compact direct maintenance correction. Baseline `82bd4f8ab84f3d45e23c9bf9b9a0cdb644d846cb`. Branch `maintenance/openrouter-metadata-retry`.

Bounded retries on authenticated OpenRouter generation metadata GET when supplier facts are transiently missing; live exchange receipt diagnostics for lookup outcomes; exact USD decimal equivalence for stream versus metadata amount checks. No additional generation POST or supplier fallback.

## Scope

| Task | Owner path                                                                                           | Outcome                                                                                            |
| ---- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| T01  | `packages/ai/models/src/execution/openrouter-generation.ts`                                          | Backoff 0/250ms/500ms/1s/2s/4s; 15s and caller deadline cap; no retry on identity or auth failures |
| T02  | `packages/domain/story-play/src/writing/steps/generate-step.ts`, `live-receipt.ts`, `usd-decimal.ts` | Sanitized lookup diagnostic on live receipt; decimal lexeme equality                               |
| T03  | Models + Story Play integration tests                                                                | Delayed 404/incomplete→qualified proof; existing `run-live-finality-qualification.sh`              |

## Exclusions

- Real OpenRouter generation or owner database mutation
- New dependencies or recovery subsystem

## Evidence

[PROOF.md](VERIFICATION.md)
