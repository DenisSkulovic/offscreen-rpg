# DER-E1-03 | source acceptance

```sh
node --test apps/agent-worker/test/qualification-native.test.mjs apps/agent-worker/test/qualification.test.mjs
```

Use injected registry/proc/clock/watch/command runners. Required: real v2 active session with null lease -> false stopped; both processes gone and verified parked/zero/ports free -> true; missing session, unreadable session/proc/lock, stale nonparked PID, live forward, foreign owner/namespace, pending optional record -> no quiescence PASS. Never-selected optional role with ordinarily parked owner remains valid; absent unprovisioned or lost session not promoted to parked. Same-name new UID, same UID new containerID or changed restart count, stale watcher record, incomplete/truncated log, failed log command, CRI wrong labels/id/node, missing cgroup proof, expired budgets -> refusal/FAIL, not inferred absence. Positive exact live and retained shutdown evidence still works; tests assert no mutation and no arbitrary exec. Preserve 17 case IDs, fixed counts, memory limits, 20-minute window, exact run IDs, privacy and uncertainty behavior. No native qualification performed. At joint 01–03 source gate acceptance lead reviews joined candidate, owner performs bounded live smoke then original matrix on fresh UUID. No completion claim before actual required proof.
