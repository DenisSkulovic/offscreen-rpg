# DER-E1 corrective source acceptance H01–H03 | source receipt

**Commission:** owner, 2026-11-30, focused corrections to the four archived DER-E1 source receipts; those Changes are not reopened. **Base:** `implementation/developer-environment-reliability` at `fe8d047a6704be2def2674691cc7d0145d71d81e`. **Branch:** `change/der-e1-h01-source-acceptance`. **Source commits:** `187532490` (T01, T02), `cd68c2346` (T03). Native Docker/Kind/Temporal, provider calls and DER-E1-05 not performed.

| Task | Realized correction |
| --- | --- |
| T01 registry custody | `runOwnedEnvironmentParkOperation` no longer falls back to the injected owner. A missing registry returns `rollback-incomplete` (`registry-missing`), an unreadable one `owner-unreadable`, before any signal, scale or session write. `ownedLaunch` writes an actual matching v2 registry record. Discriminator removes or corrupts the registry after selection and before rollback and asserts zero signal, scale and session writes. v1 unchanged. |
| T02 port proof | `probeLoopbackPortOccupied` and `probeLoopbackPortOccupiedSync`: connect = occupied, `ECONNREFUSED` alone = free, timeout, other error, subprocess failure or anything else = `'unknown'`. Only a strict `false` is free. Admission refusals (`unverified-game-port`, `unverified-tilt-port`), forward start, the legacy forward supervisor and the readiness announcement refuse on unknown. `parkSelectedEnvironment` requires a positive free observation before release, including the already-parked path (`port_unverified`, `conflicting_listener`). Automatic rollback and explicit stop default to observing both owned ports. `ownedProcessesStopped` literal false predicate untouched. |
| T03 watcher custody | `qualification-native.mjs` requires a live exact running watcher (via `custodyNow`) before and after every non-initial observation and live log/metric boundary; initial is the only exemption. Serving admission requires a matching watch row and follower marker (pending or complete; retained evidence still complete). `qualification-watch.mjs` stops owned watcher and followers and exits nonzero when invalid state cannot be published, and validates the finalize receipt and journal before `closed-after-finalize`. `runStage` keeps the durable finalize invalidation gate with reason `final-evidence-invalid` and preserves the detailed failure in stage evidence. Historical closed-after-finalize evidence stays readable and never admits a new qualification. |

## Proof (offline, at the corrected tip)

- DER-E1-01 command, nine `tools/dev-environments` suites: 253/253 PASS.
- DER-E1-02 command (`der-agent-artifact`, agent-worker, tilt, v2-cli-startup, web-readiness, native, qualification): 265/265 PASS.
- DER-E1-03 command plus `qualification-watch.test.mjs`: 99/99 PASS; positive campaign passes all 17 cases.
- DER-E1-04 command (`dev-slot-startup.test.mjs`): 63/63 PASS.
- Existing assertions changed (none weakened): the finalize invalidation reason is now `final-evidence-invalid`; a non-`retainedOnly` `logs.collect` without custody refuses `watcher-missing`; park/rollback fixtures now inject an explicit free-port seam.

## Known limits

The privacy-then-watcher-failure `runStage` test injects the native refusal codes through the fake world; the native adapter boundary refusals are proved separately in `qualification-native.test.mjs`. The CLI nonzero exit is asserted from the source expression and the published-state result, not by spawning the CLI. A Pod that becomes ready before its follower marker is written is refused fail-closed without retry. Joint 01–03 native acceptance and the live smoke remain NOT RUN and owner-gated.
