# OPENROUTER-METADATA-RETRY proof

Baseline: `82bd4f8ab84f3d45e23c9bf9b9a0cdb644d846cb`.

| Check                            | Command                                                                                                                                 | Result                                      |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Models OpenRouter + live receipt | `pnpm --filter @offscreen/models exec node --test test/integration/openrouter-generation.test.ts test/integration/live-receipt.test.ts` | PASS (20/20)                                |
| LIVE-FINALITY-01 qualification   | `scripts/run-live-finality-qualification.sh`                                                                                            | PASS (2026-12-08, disposable PostgreSQL 18) |

## Focused regression notes

- Production `lookupOpenRouterGeneration` retries 404 → incomplete → qualified with one scripted dispatch in `generateStep`.
- Identity mismatch stops after one GET; persistent 404 exhausts six attempts; abort during backoff yields `lookup-cancelled`.
- Equivalent decimal stream and metadata amounts (`0.00046365` vs `4.6365e-4`) settle without `contradictory-receipt`.

## Not run

- Owner `DATABASE_URL` or live OpenRouter generation against production account data.
