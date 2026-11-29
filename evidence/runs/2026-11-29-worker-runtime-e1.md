# Worker Runtime E1 bounded source acceptance | 2026-11-29

**Disposition: initial source foundation ACCEPTED by the owner. Native operational qualification is DEFERRED, not passed.** Original WR-E1-06 joint qualification is **not** represented as PASS. [Receipt](../../work/designs/archive/worker-runtime/implementation-record/ACCEPTANCE-RECEIPT.md) · [Task](../../work/tasks/open/2026-11-29--wr-e1-native-qualification-matrix/TASK.md).

**Accepted source:** `f81341694dc7412d42facf3df28073eb7bb3eafc` on `implementation/worker-runtime`. Offline-qualified joined candidate `6d6fafcdb7c3fe80f9bd0da320546ddf230b437`.

## Offline

| Item | Result |
| --- | --- |
| Joined focused tests at `6d6fafcdb` | 618/620 passed; the two failures are existing lifecycle failures that match the main baseline |
| Module-graph baseline | errors unchanged |
| Four existing application closures | unchanged |
| Correction pass H01–H05 | agent-worker 121/121, host proof-session 23/23, typecheck clean (fakes only) |

## Native observations (owner-operated, ordinary dev-2, no provider calls)

| Item | Observation |
| --- | --- |
| Platform stdin correction `9c6a3b28a2cc3163fc8227d724ee11f525a6f1a0` | proven live through ordinary dev-2 bootstrap |
| Shutdown timestamp correction | measures from graceful deletion initiation; included at the final source SHA |
| dev-2 provisioning | six-workload readiness passed in 289.4 s |
| Agent Worker activation | passed in 397.6 s; both Kind nodes received the immutable artifact |
| Bundle bytes | local and container bundle bytes differed. Dependency pins and the complete plugin snapshot matched. Container bundle sha256 `5a68fe93eeb765ea49f3ed6a0b0d3b597b84a81d710122b3582b0f7feb803b06` verified by the operator |
| Campaign `35a98483-a355-4edd-a1fb-7a404e1a3aea` | admission PASS; lean-cold-1 PASS; normal **FAIL** (`agent-exec-lease`); every other case **NOT RUN** |
| Normal failure mode | the ownership gate refused before the client subprocess started; no Temporal mission was submitted |
| Owner stop of dev-2 | succeeded; the Worker Pod was observed terminating with phase Succeeded; watcher stopped. **Not** a shutdown qualification |

## Known unresolved defects (preserved in the owners)

1. The V2 launcher writes session PID and start ticks but leaves the legacy registry lease null, and agent execution requires that lease.
2. Qualification process observation infers stopped processes from the absent registry lease.
3. The driver requires host-built bundle bytes to equal container-built bytes (hand-reconciled for this specimen only).
4. Repeated expensive image builds need a separate fingerprint/cache investigation.

## Not established

Native dispatch, duplicate and malformed negatives, lean RAM and capacity, replay and same-generation replacement, two replicas, shutdown and privacy qualification, and cleanup. The shutdown disposition is unchanged: the first `draining` event is an application-observed signal-handling boundary, not an independently measured SIGTERM arrival. Unverified live: `kubectl exec cat`, `memory.peak`, the `0::/` cgroup read, `crictl`, the controller-managed field whitelist, proto-JSON replay on the real helper.
