# WR-E1-06 | task queue

Base SHA: `38b4a2da9d0a47f8569a687c596c25f5e05bb1d1`; recheck target before dispatch. Change state: READY (dependency-gated), not commissioned; selected task: none. Contract: [application](../../../../../../docs/technical/platform/agent-worker.md), [group](../../../../../designs/archive/worker-runtime/implementation-record/README.md). Shared path lock: parent; serial T01–T04; separate worktrees for parallel Changes.

## T01 | Maintained proof driver and replay helper | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: 01–05 joined

May write: `apps/agent-worker/test/qualification.mjs`, `test/qualification.test.mjs`, `src/client/{proof,replay}.ts`; `tools/dev-environments/src/application/dev-agent-client.mjs` bounded internal proof invocation extension only

Must not write: no provider/test controls in daemon, no direct kube mutation, no new service

Read: 03 exact-run client and replay SDK, 05 owner exec and custody, [PROOF native gate](PROOF.md#native-gate-explicit-separately-scoped-operator-permission)

Algorithm: Build provider-free acceptance driver using existing trusted owner-lock/pod identity invocation. Host command `node apps/agent-worker/test/qualification.mjs --instance dev-N --run-id UUID --stage <fixed-stage> --authorize-live worker-runtime-e1` (real values, no defaults); operator explicitly starts/parks via dev CLI between stages. Driver runs admitted exact `node /app/apps/agent-worker/dist/client/proof.js` inside selected Pod for malformed/burst/history, never daemon control flags. Stage reads same private run journal, accepts next exact stage only with prior verified prefix, no automatic resumption of uncertain starts. Explicit allowlist of fixed case IDs and bounded counts; durable private journal before submit, ack before observe, no automatic restart or retries; support read-only evidence collection and replay helper from exact app bundle with actual history Workflow ID and zero model calls. Proof-only raw malformed submit to fixed admitted queue, no app test args. Implement the exact framed burst protocol in PROOF §Burst acknowledgment and lock custody, using 05 `withOwnedAgentExec` explicit handle through settlement and final verification. One client process/connection, all five canonical intents durable before exec, host fsync of each ack before confirm, no result consumption until all confirms. Do not use buffered exec or sync lock callback. Preserve partial prefix and original UUIDs on failure. Replay exact image offline after park per PROOF. Driver accepts explicit selected slot and opt-in authorization token/owner selection; no implicit context or namespace; only owner lifecycle commands for activation/park, no scale/delete. Capture cgroup/Pod/log identities, exact event joins and all proof predicates. Offline injectable adapters; do not run native until operator gate.

Test: node --test apps/agent-worker/test/qualification.test.mjs

Negative: missing/duplicate/late/unmatched event, wrong history/run/queue, unbound cgroup, OOM/unknown peak, missing case, uncertain custody; plus persistence failure after one ack, lost confirm/transport before remaining acks, malformed/out-of-order frames, attempted park while pending, no consumption before all durable acks; no false PASS

Stop: actual owner seam cannot support safe proof or native exact replay

Receipt: driver source and offline discrimination

## T02 | Joined offline acceptance | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: T01

May write: only focused fixture corrections within T01 or separately authorized corrective Change

Must not write: no source changes to make failing product contract pass

Read: PROOF offline, group register, actual joined source

Algorithm: Acceptance lead executes offline gate once, captures exact baseline, test commands and status, stop on new material regression. Preserve other designs. No native without permission.

Test: PROOF offline commands

Negative: no skipping required checks or old evidence misattribution

Stop: failed gate or DE/E2 prerequisite drift

Receipt: joined source qualification receipt

## T03 | Owned native qualification | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: T01/T02 plus explicit operator permission/capacity and accepted DE generic evidence

May write: only owner-scoped run journal and dated evidence; live mutations via existing 05 owner

Must not write: no foreign release/cluster/platform changes, no spend, no hidden app fault controls

Read: PROOF native gate and completeness oracle, app README, dev runbook

Algorithm: Acceptance lead/operator run complete matrix with bounded deadlines, preserve evidence before stop; do not delegate broad/live campaign to coding children. Capacity fallback only under explicit owner permission. No automatic repeat, no PASS by omission, preserve journal on failure.

Test: exact native matrix and resource predicates

Negative: wrong identity, duplicate effects, missing peak/events, unverified cleanup or skipped case blocks joint acceptance

Stop: any actual contract failure or unsafe/unknown custody

Receipt: SHA-bound native receipt, all residuals and retained state

## T04 | Owner acceptance and closure | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: all required checks PASS + owner accepts exact candidate

May write: dated evidence, STATUS and applicable canonical/runbook/Design/change archive/register links, no unrelated docs

Must not write: no main merge until accepted joint gate; no claim beyond actual proof

Read: PROOF closure and group lifecycle, canonical technical owner

Algorithm: Reconcile demonstrated vs selected and nonblocking dispositions; record fallback if used, archive and join exact packet, transfer deferred obligations and unique evidence, verify archived receipt and no open packet, then Design-level integration only per owner commission and final drift check. If not qualified leave open.

Test: read-only scoped link/receipt checks and git diff --check

Negative: no certified status on missing proof

Stop: owner acceptance or prerequisite absent

Receipt: archive/join receipts and exact accepted SHA
