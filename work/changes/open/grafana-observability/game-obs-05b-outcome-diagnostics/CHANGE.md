# GAME-OBS-05B | Gameplay outcome and reconciliation diagnostics

**State: SOURCE CANDIDATE, awaiting independent review.** Not on `main`.

## Authority

Owner commission 2026-12-08, compact direct Change. Inspected baseline `1bf1daf836bfe8c2e896b155b442d60f53633e40`; branch base `main` `3aa368fa751a2d75694070c6df266a2baf94709b`. Branch `change/game-obs-05b-outcome-diagnostics`, worktree `/home/dskul/projects/offscreen-rpg-game-obs-05b`. Target `main` after review. No main merge or paid call.

## Outcome

`activity completed` now says what `bind`, `closeFinance`, `publish` and `admitOpening` decided, why a settlement is held, and what a reconcile pass did. The [Story Play README](../../../../../packages/domain/story-play/README.md#activity-diagnostics) owns the vocabulary and the [signal contract](../../../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07) the admission rules.

**Exclusions:** Workflows and their return contracts, reconciliation behavior, financial transactions, database, tracing, identifiers, dependencies, Worker host source.

## Proof

| Check                                                                                  | Result       |
| -------------------------------------------------------------------------------------- | ------------ |
| `turbo run build typecheck test` for Story Play, Worker and their dependencies         | PASS         |
| `infra/platform/observability/tests/d1-*.test.mjs`                                     | PASS (86/86) |
| One throwaway pinned Collector with this file's processors, fed synthetic OTLP records | PASS, below  |
| Records produced by a running Worker, delivery to Loki, the runbook's queries          | NOT RUN      |

**Collector probe (2026-12-08).** The processors of `collector.yaml` were loaded unchanged, with a plain OTLP/HTTP receiver and the debug exporter in place of the TLS receiver and the backends. The container used no volume and one random loopback port, and was removed. Seen: each allowed outcome and reason kept; a wrong pairing, wrong type or unknown word removed with the record kept; counts kept at 0 and 250 and removed at 251, -1, a string, a double and a boolean; no new field on started, cancelled or failed records; a record without new fields admitted; no canary string in the output. It also showed GAME-OBS-05A's two API warnings admitted at WARN and dropped at other severities.

## Limits

- A hold that stays held is reported once, by `closeFinance`, and not by later reconcile passes.
- Holds and failed closes decided by the reconciler appear only as `attemptsClosed`, without a reason.
- Records still carry no per-execution identifier.
