# GAME-OBS-05B | Gameplay outcome and reconciliation diagnostics

**State: DONE AT SOURCE SCOPE.** Compact direct Change, squash-joined to `main` at `6827df28d`. Independent review ACCEPT of `d819babf41fb495349151ec622e8366d16ef6b71`.

## Authority

Owner commission 2026-12-08, compact direct Change. Inspected baseline `1bf1daf836bfe8c2e896b155b442d60f53633e40`; branch base `main` `3aa368fa751a2d75694070c6df266a2baf94709b`. Branch `change/game-obs-05b-outcome-diagnostics`, worktree `/home/dskul/projects/offscreen-rpg-game-obs-05b`. Target `main` after review. Owner commission to join after review, same date. No paid call.

## Outcome

`activity completed` now says what `bind`, `closeFinance`, `publish` and `admitOpening` decided, why a settlement is held, and what a reconcile pass did. The [Story Play README](../../../../../../packages/domain/story-play/README.md#activity-diagnostics) owns the vocabulary and the [signal contract](../../../../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07) the admission rules.

**Exclusions:** Workflows and their return contracts, reconciliation behavior, financial transactions, database, tracing, identifiers, dependencies, Worker host source.

## Proof

| Check                                                                                  | Result       |
| -------------------------------------------------------------------------------------- | ------------ |
| `turbo run build typecheck test` for Story Play, Worker and their dependencies         | PASS         |
| `infra/platform/observability/tests/d1-*.test.mjs`                                     | PASS (86/86) |
| One throwaway pinned Collector with this file's processors, fed synthetic OTLP records | PASS, below  |
| Records produced by a running Worker, delivery to Loki, the runbook's queries          | NOT RUN      |

**Collector probe (2026-12-08).** The processors of `collector.yaml` were loaded unchanged, with a plain OTLP/HTTP receiver and the debug exporter in place of the TLS receiver and the backends. The container used no volume and one random loopback port, and was removed. Seen: each allowed outcome and reason kept; a wrong pairing, wrong type or unknown word removed with the record kept; counts kept at 0 and 250 and removed at 251, -1, a string, a double and a boolean; no new field on started, cancelled or failed records; a record without new fields admitted; no canary string in the output. It also showed GAME-OBS-05A's two API warnings admitted at WARN and dropped at other severities.

Records that came out, in order sent (durationMs omitted; synthetic input, not Worker output):

```text
info  activity completed  closeFinance outcome=held reason=open_incident
info  activity completed  closeFinance outcome=held              (unknown reason sent)
info  activity completed  closeFinance outcome=held              (integer reason sent)
info  activity completed  closeFinance outcome=sealed            (reason sent)
info  activity completed  publish                                (outcome held sent)
info  activity completed  bind                                   (unknown outcome sent)
info  activity completed  bind                                   (integer outcome sent)
info  activity completed  bind outcome=refused
info  activity completed  admitOpening outcome=not_due
info  activity completed  abandon                                (outcome sent)
info  activity completed  reconcile started=0 openingsAdmitted=250
info  activity completed  reconcile failed=3                     (outcome and reason sent)
info  activity completed  closeFinance                           (count sent)
info  activity completed  publish                                (no new field sent)
info  activity started    bind                                   (outcome and count sent)
info  activity cancelled  bind                                   (outcome sent)
error activity failed     closeFinance failureCode=story_play_activity_failed  (outcome and reason sent)
warn  redis connection error                                     (also sent at info: dropped)
warn  story play attempt start failed; left to the reconciler    (also sent at error: dropped)
```

## Review

**ACCEPT**, candidate `d819babf41fb495349151ec622e8366d16ef6b71` (2026-12-08, independent review, relayed by the owner). No blocking findings.

## Limits

- A hold that stays held is reported once, by `closeFinance`, and not by later reconcile passes.
- Holds and failed closes decided by the reconciler appear only as `attemptsClosed`, without a reason.
- No per-attempt correlation: records carry no attempt, story or execution identifier.
- Delivery from a running Worker and the queries against a real Loki are unverified.
