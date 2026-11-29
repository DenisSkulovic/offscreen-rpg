# DER-E1-01 | source acceptance

From root:

```sh
node --test tools/dev-environments/test/dev-environment-session.test.mjs tools/dev-environments/test/dev-tilt.test.mjs tools/dev-environments/test/dev-v2-cli-startup.test.mjs tools/dev-environments/test/dev-agent-worker.test.mjs tools/dev-environments/test/dev-slot-operation-lock.test.mjs tools/dev-environments/test/dev-worktree-registry-v2.test.mjs tools/dev-environments/test/dev-worktree-allocator.test.mjs tools/dev-environments/test/dev-web-readiness.test.mjs tools/dev-environments/test/dev-fu03-startup.test.mjs
```

Required positive/negative cases (fake processes, registry, lock and Kubernetes): actual published null-lease active session admits one exec; conflicting lease/processIdentity/checkout/namespace/port/slot/cluster/flags or PID/ticks refuses; missing/unreadable `/proc` != gone; known ESRCH gone; reused PID never signalled; PID same but ticks changed between exec pre/post -> uncertain. Park verifies both processes and ports before zero workload/release; stale forwarder cannot pass idempotent park; missing or failed signal retains incomplete fence; no foreign resource writes. Race: delayed backend readiness then stop wins -> no spawn or write; spawn/publish wins -> stop rereads forward PID and stops both; previous launcher callback after new activation -> no mutation; cancellation while reconcile pending cannot release/park before completion; early exit before publication observed; missing ticks before publication refuses bare kill/scale; publication failure settles exact owned child or reports uncertainty; failed lock acquisition cannot self-await or release another holder. Keep v1 compatibility and sibling slot isolation. Status must never return Ready for missing/unreadable/foreign/dead active session; parked is distinct.

No expected failures in named suites. Historical two `dev-slot-startup` shell fixture failures are outside 01 write scope; do not claim they passed, 04 adjudicates them. No live qualification credit. On exact joined 01 source gate, 02 can dispatch after its commission; 03 consumes the shared authority. Acceptance lead owns native smoke and canonical docs reconciliation.
