# Planner standard | from accepted outcome to dispatchable mechanisms

**Owns:** the planner's method: source-grounded investigation, the mechanism map, Change and work-unit shape, dependency and parallel-dispatch design, the proof boundary, submission scale, continuous development flow and the artifact handoff. Material new architecture first passes the [design method](../rules/target-driven-renewal.md). The [task card](task-execution-standard.md) owns the card format and worker duties, [coordination](bounded-parent-orchestration.md) owns dispatch and joins, and the [readiness review](packet-readiness-review.md) owns the formal packet review. Client adapters such as [CHATGPT.md](../../CHATGPT.md) describe only that client's access.

## Continuous development flow

**The delivery unit is the complete authorized assignment**, not one document, finding, card or commit. If authorized to prepare eleven packets, prepare eleven. Address the complete known set of blocking findings in one coordinated correction; do not repair deferred Medium or Low findings in that cycle. Internal checkpoints and intermediate commits preserve progress; they are not owner decisions.

Continue until the assignment is complete or a genuine stop applies: a consequential unresolved product or architecture decision, a permission boundary, unavailable indispensable source or evidence, a material contradiction needing owner judgment, or a blocker that prevents further useful work. When one part is blocked, continue the rest. Batch owner questions. Do not ask the owner to reauthorize commissioned work, and do not claim background progress the environment cannot perform. [Work authority](../rules/work-authority.md#dependency-readiness-is-not-a-planner-blocker) owns readiness versus commission.

Prepare the batch, review it, resolve Critical and High findings together, then re-review by impact; normally one comprehensive review and one focused correction suffice. Release independently ready Changes while a blocked sibling stays blocked.

At a material owner decision, deliver the [owner decision briefing](owner-decision-briefing.md): the reviewed batch, actual path map, scale, dependency graph, proof and remaining holds. Routine dispatch and joins need no new approval.

### Active lifecycle ownership

Every agent owns progress within its scope. A Design owner, coordinator or supervisor also owns advancement of its evolution or lane toward a measurable engineering outcome. A reviewer owns a decisive, bounded verdict, not indefinite improvement. Ownership of momentum grants no extra permission and never relaxes required proof.

**Continuous orientation.** At kickoff, resume, each substantive result, review, receipt or authority change, and before another iteration, check from actual records and source:

- **Where are we?** Scope, stage, revision and status; what changed since the last checkpoint; what is claimed versus observed.
- **Is the evidence enough for the next consequential action?** Separate observed facts, reported results, inference and authorization. A receipt shows that a test was reported to pass, not that it proves the claimed guarantee. Approval is authority, not technical truth. Check only decisive or changed premises, at a depth matched to risk. Bounded executors check the premises their own assignment relies on.
- **What is the next milestone,** its exit criteria, authority and real blocker? Can other authorized work advance independently? If a later owner can safely adapt a refinement, transfer it and close the current stage.
- **Is another pass worth its cost?** Count real review and correction iterations and what they achieved. Commits, tokens and document growth are not progress. Prefer a bounded experiment, direct implementation or handoff over another broad pass.

**Act on the assessment.** Continue when the next step is clear; stop polishing when a pass would only repeat settled analysis; when iterations keep finding material defects, question the premise or scope. If blocked, name the exact decision, proof or permission, its owner and release condition, and continue unaffected work. Returned verdicts, receipts and owner decisions continue the cycle. At handoffs or stalls, state the milestone, advancement, blocker and next action. No new tracking artifact, timer or gate. See the [coordination example](../../WORKFLOW.md#example-three-lane-coordination).

## Work units

| Unit              | Purpose                                                              | Home                                                          |
| ----------------- | -------------------------------------------------------------------- | ------------------------------------------------------------- |
| Undertaking       | A transformation spanning many units                                 | `work/undertakings/`                                          |
| Design            | Resolve consequential unknowns and defend the target                 | Design dossier                                                |
| Change            | One independently measurable documentation or implementation outcome | `work/changes/open/<leaf>/`                                   |
| Card (T-ID)       | One bounded mechanism assigned to one worker                         | The Change's TASKS.md                                         |
| Evaluation        | Observe existing behavior                                            | Evidence or an operational [Task](../../work/tasks/README.md) |
| Direct minor edit | Typo, link or mechanical fix                                         | Its existing owner; no packet                                 |

An **implementation** Change edits code, tests, scripts, schemas, migrations or build and runtime configuration. A **documentation** Change edits maintained specifications or policy and never silently expands to executable edits ([documentation-only Changes](../rules/documentation.md#documentation-only-changes)). A Change needs an exact intended delta and a falsifiable outcome: "improve memory" is a program; "distinguish published revisions in the report" is a Change.

A Design with several current Changes uses one group folder, `work/changes/open/<design-slug>/<leaf>/`. The group has a README and no `CHANGE.md`; it is the operational index for the batch (register, dependencies, collisions, implementation branch). No separate tracker, ledger or schedule file. Placement is independent of readiness and commission. [Repository structure](../../REPOSITORY-STRUCTURE.md) owns backlog, archive and retirement.

| State        | Meaning                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------- |
| Proposed     | Missing agreement, source audit or ratification; no implementation                                |
| Ready        | Exact scope, authority, impact, source and proof; may be dependency-gated; still needs commission |
| Implementing | Authorized delta underway                                                                         |
| Verifying    | Edit exists; required proof or review remains (IMPLEMENTED — ACCEPTANCE PENDING)                  |
| Blocked      | A named decision, prerequisite, environment or permission prevents progress                       |
| Done         | Outcome landed, required evidence and reconciliation complete                                     |
| Cancelled    | Retired with reason; unique meaning and evidence preserved                                        |

## Source-grounded investigation

1. **Verify the ground.** Actual repository, integration branch and HEAD, rules, queue, related open and archived work, in-flight worktrees and permissions. Mark inaccessible indispensable source as such; never guess a path or readiness.
2. **Establish the target requirement set before the mechanism.** Read the affected [requirement sets](../rules/documentation.md#requirement-sets), then state what the outcome adds, changes, removes and excludes, each linked to its owner ([design method](../rules/target-driven-renewal.md#governing-rule)). Distinguish required intent from implemented behavior and from demonstrated qualification; current code and old tests are not the requirement. A bug fix cites the unchanged requirement it restores. A requirement set that is missing or contradictory for the affected scope is reconciled first, with its owner where the meaning is consequential. Apply [standard-first engineering](../rules/architecture-boundaries.md#standard-first-procedure-before-writing-any-new-structure): prefer deletion, native APIs, ordinary framework files and maintained dependencies over a new layer. Return an architecture-law conflict to the Design owner. Do the [external research](../rules/target-driven-renewal.md#external-research-is-an-engineering-input-not-optional-decoration) yourself; never delegate architecture research to construction workers.
3. **Trace the real path:** entrypoints, owning functions, mutable rows and IDs, transaction or checkpoint, outbox and consumers, readers and UI. Read the implementations, schemas, tests, configuration, callers and composition roots. Identify retries, failure, concurrency, migration, permissions, privacy and spend. For workload-sensitive choices, establish the [production workload and capacity](../rules/target-driven-renewal.md#production-workload-and-capacity) envelope and carry the limits and overload behavior into the packet.
4. **Settle consequential semantics.** Transaction, security, financial and migration algorithms, permissions, idempotency and failure behavior are decided before commission. A Critical or High choice that cannot be settled makes the affected scope PLANNER-BLOCKED.

Depth follows risk, not file count. Record common source facts once in the group README or SOURCE-MAP and let cards link the relevant slice.

## The mechanism map

Before writing cards, name the canonical current requirements and the target delta, or the justified unchanged disposition, for every affected owner. The map is not valid without that reading. A summary of the code is not the requirement set. Then compare the existing implementation with the target and give each affected mechanism (a coherent unit such as "the writer-turn loop, its counters, limits and their tests") one disposition, tied to the requirements it serves:

- **Retain:** it already meets a target requirement. Name the requirement, consumer, protected capability or necessary boundary.
- **Remove:** it serves no target requirement: superseded code, duplicated state, unnecessary interfaces, unconsumed generality and obsolete tests. Leaving unnecessary machinery in place is what needs justification.
- **Modify:** it serves a requirement but contradicts or misses part of it. State the final shape and the observable outcome.
- **Add:** a required capability or guarantee nothing provides yet.

Every target requirement in scope ends up covered by a retained, modified or added mechanism, or is recorded as unproved with its proof owner.

Name three approaches (fix at the point of failure, work around elsewhere, add an abstraction) and pick the direct fix unless one sentence says why it fails. Each fact gets one authoritative owner; an invariant may be enforced at several trust boundaries with distinct purposes. Build a capability only for a consumer in this evolution or an intent the owner expressed. Simplifying the implementation of an approved outcome needs no owner approval when behavior, intended capabilities, contracts, boundaries and guarantees are kept; a change to a protected outcome does ([work authority](../rules/work-authority.md)).

Size the expected change with `pnpm repo:footprint --base <ref>` for per-package growth. `pnpm check:structure` enforces structural limits during construction ([code quality](../rules/code-quality.md)). Positive net growth must earn its place against a smaller direct alternative, and the plan, not the worker, makes that case for new machinery.

## Dependencies and parallel dispatch

**Parallelism comes from independent mechanisms, never from splitting one mechanism by file.** Two cards are independent only when they share no mechanism, write path, generated or build output, lockfile, migration, package export, fixture, database schema, port, cluster resource or Git index, and neither needs the other's unlanded result. Separate paths alone do not prove isolation. Settle shared types and contracts first, then dispatch the independent mechanisms together and run checks at the end ([verification](../rules/verification.md#construction-integration-and-qualification)). Some Changes are serial, which is healthy. Never split an atomic transaction, security, financial or migration boundary to create parallel work.

Map the Change graph in the group README before writing cards:

| Relationship          | Meaning                                                             |
| --------------------- | ------------------------------------------------------------------- |
| Source dependency     | A named card in B needs an actual source postcondition from A       |
| Ownership collision   | A and B cannot write the same resource at once; either may go first |
| Acceptance dependency | B builds without A, but acceptance of B or the Design needs A       |
| Independent           | Separate worktrees can proceed safely                               |

Do not turn a collision into a direction or copy a total order the source does not require. Each Change records its real predecessors, the postcondition it releases, the mechanisms and shared resources it owns, collisions, the proof before its own join, and the Design acceptance that stays open after it. Each commissioned Change has its own coordinator, `change/<id>-<slug>` branch and worktree, joining the Design's implementation branch under the [Git lifecycle](../rules/git-lifecycle.md#mandatory-change-branch-policy). Plan coherent main source checkpoints and consumer release under [verification](../rules/verification.md#frequent-main-source-checkpoints-and-dependency-release). Only where an architectural seam is genuinely uncertain and being wrong would mean redoing much of the batch, prove it early with a thin end-to-end path while unrelated work proceeds. Correct an unnecessarily serial schedule in place within the authorized batch.

## Proof boundary

Plan proof by guarantee, using the retirement table in [verification](../rules/verification.md): behavior no longer required leaves with its tests; a guarantee the successor already proves reuses that proof; an indispensable unproved guarantee gets the smallest meaningful witness before the affected acceptance; a violated guarantee is fixed first. Old tests have no authority just because they exist.

Every construction card runs `pnpm check:structure`; no card has "no checks". Where a card owns behavioral proof, give the command, working directory, fixtures, expected result and a discriminating negative where it discriminates. Where behavior is proved later, name the source postcondition and the downstream proof owner. Heavy proof belongs to the acceptance lead and the owner at its boundary.

## Packet files and submission scale

A compact direct Change ([review policy](../rules/review-policy.md#investigation-depth)) normally fits in `CHANGE.md` alone, with the template's impact and reconciliation fields. A material multi-card delegated Change uses these roles; never create empty companions:

| File                         | Contents                                                                                                                                  |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| CHANGE.md                    | Front door: outcome, authority, baseline, scope and exclusions, permissions, mechanism map, route to cards and proof, closure obligations |
| TASKS.md                     | Dispatch index and [mechanism cards](task-execution-standard.md#tasksmd-format)                                                           |
| SOURCE-MAP.md                | Verified SHA, caller and data graph, source facts, named gaps; no dumps or chronology                                                     |
| EXECUTION.md / INTERFACES.md | Only when consequential algorithms or interfaces do not fit the cards or a canonical owner                                                |
| PROOF.md                     | The assigned proof boundary, commands, fixtures, negatives, owners and cleanup                                                            |
| PLAN.md                      | Only a single current checkpoint: phase, blocker, next step, revision                                                                     |

**Hierarchy:** Undertaking, then Design, then Change, then card. Prefer one measurable outcome per Change. **Seven cards is a strong default**; nested subcards count. Exceed it only when splitting would add coordination, break an atomic boundary or raise integration risk. A card is about 150 words by default; that is not a limit. These are signals, not gates:

| Scale    | Design documents / prose | Change cards / documents / prose |
| -------- | ------------------------ | -------------------------------- |
| Small    | 1–4 / up to 15 KiB       | 1–2 / 1–3 / up to 8 KiB          |
| Standard | 4–8 / 15–50 KiB          | 3–5 / 3–6 / 8–20 KiB             |
| Large    | 8–15 / 50–100 KiB        | 6–7 / 6–8 / 20–35 KiB            |

Above the upper band, consolidate, simplify or split into separately defensible units. Size is High only when it prevents reliable review, hides a decision, forces unbounded worker context or creates contradictory authority. When size matters to a verdict, measure at the exact SHA (`git ls-tree -rl <sha> -- <folder>`); never fabricate timing or token figures, pad, or fragment files to game a number.

## Artifact handoff

When the assigned designer, planner or reviewer cannot write the repository, deliver a complete scoped artifact for a local custodian. For read-only ChatGPT edits the default is the downloadable Python helper described in [the client adapter](../../CHATGPT.md#local-git-patch-delivery), with its two ready-to-paste commands (apply without commit; publish without force); that adapter owns the commands and refusal rules. Other clients may use an inline artifact, ZIP or patch. State repository, base branch and full SHA, target branch, scope, additions, modifications, explicit removals, assumptions, validation actually run and limitations.

The custodian verifies the target branch and affected paths. A moving tip, unrelated commits and nonoverlapping edits in the same file are not refusal reasons; actual overlap, ambiguity, lost authority or semantic drift are. Preserve unrelated work, apply only authorized edits, run focused checks, commit under policy and report the resulting SHA. An artifact is not integration, approval or permission for live operations.

## Checkpoints

At a meaningful interruption, update the Change's current PLAN checkpoint if it has one: phase, files, checks, unresolved issue, next step and source revision. It is not a diary.
