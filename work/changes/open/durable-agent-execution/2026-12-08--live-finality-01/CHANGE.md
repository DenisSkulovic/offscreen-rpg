# LIVE-FINALITY-01 | OpenRouter operational settlement

| Field | Value |
| --- | --- |
| Branch | `change/live-finality-01-openrouter-settlement` |
| Base | `50153e81c374e9d0869aa87a375f1cf3829d7ef4` |
| Route | compact direct Change |

Qualify OpenRouter generation metadata as operationally final for non-BYOK routes; bind final-charge authentication to the qualified supplier receipt and complete T1 exchange binding; preserve Usage discrepancy, hold and reconcile semantics. Scripted lanes unchanged.

## Scope

- T01 qualified supplier receipt in `@offscreen/models/execution`
- T02 financial evidence in Story Play `generate-step`, `binding`, `settle` and live exchange receipt
- T03 provider-free transport-to-settlement integration proof
- T04 protected local reconciliation command preparation (dry-run default; no owner DB mutation in qualification)

## Out of scope

- Merge, live spending activation, architecture reopening, unrelated cleanup.