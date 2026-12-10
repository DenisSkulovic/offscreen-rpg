# Planning | from a baseline to issues and subtasks

**Owns:** the tech lead's method: source investigation, the mechanism map, issue shape, dependencies and parallel dispatch, the verification plan, issue record files and scale, the subtask format, developer duties and the artifact handoff. Architecturally significant work first passes [design practice](../rules/design.md). [Coordination](coordination.md) owns running a selected issue; [review policy](../rules/review-policy.md#plan-review) owns the plan review. Client adapters such as [CHATGPT.md](../../CHATGPT.md) describe only that client's access.

## Deliver the whole assignment

**The unit of delivery is the complete assignment,** not one document, finding, subtask or commit. If asked to plan eleven issues, plan eleven. Fix the complete known set of blocking findings in one coordinated correction; leave deferred Medium and Low findings alone. Internal checkpoints and intermediate commits preserve progress; they are not owner decisions. Continue until done or a [genuine stop](../rules/decision-rights.md#genuine-early-stop-conditions) applies; when one part is blocked, continue the rest and batch owner questions.

### Own the progress

Every agent owns progress within its scope; a coordinator or design owner also owns moving its increment toward a measurable outcome. A reviewer owns a decisive, bounded verdict, not indefinite improvement. Owning momentum grants no extra permission and never relaxes required verification.

At kickoff, on resume, at each substantive result and before another iteration, check from actual records and source:

- **Where are we?** Scope, stage, revision and status; what changed; what is claimed versus observed.
- **Is the evidence enough for the next consequential action?** Separate observed facts, reported results, inference and authorization. A verification record shows a test was reported to pass, not that it verifies the claimed guarantee.
- **What is the next milestone,** its exit criteria, authority and real blocker? Can other authorized work advance independently?
- **Is another pass worth its cost?** Count real review and correction iterations and what they achieved. Commits, tokens and document growth are not progress. Prefer one experiment, direct implementation or handoff over another broad pass; when iterations keep finding material defects, question the premise.

If blocked, name the exact decision, verification or permission, its owner and release condition, and continue unaffected work.

## Issue shape

An issue needs an exact intended outcome that can be shown false: "improve memory" is an initiative; "distinguish published revisions in the report" is an issue. A **documentation** issue edits maintained specifications or standards and never silently expands into executable edits ([documentation issues](../rules/documentation.md#documentation-issues)). Prefer one measurable outcome per issue. Issue types and states are defined in the [process model](../../WORKFLOW.md#work-items).

An epic with several issues has its own folder inside its parent, holding `EPIC.md` and one folder per issue ([layout](../../work/README.md#layout)). `EPIC.md` is the epic plan: issue list, dependencies, collisions and the epic branch. No separate tracker, ledger or schedule file.

## Source investigation

1. **Verify the ground:** actual repository, target branch and HEAD, rules, queue, related open and archived work, in-flight worktrees and permissions. Mark inaccessible indispensable source as such; never guess a path or readiness.
2. **Establish the target requirement set before the mechanism.** Read the affected [requirement sets](../rules/documentation.md#requirement-sets), then state what the outcome adds, changes, removes and excludes, each linked to its owner ([requirements analysis](../rules/design.md#requirements-analysis-comes-first)). Keep required intent, implemented behavior and demonstrated qualification apart. A fix cites the unchanged requirement it restores. A missing or contradictory requirement set for the affected scope is reconciled first, with its owner where the meaning is consequential. Apply [standard-first engineering](../rules/architecture-boundaries.md#standard-first-procedure-before-writing-any-new-structure). Do the [external research](../rules/design.md#external-research) yourself; never delegate architecture research to developers.
3. **Trace the real path:** entrypoints, owning functions, mutable rows and IDs, transactions or checkpoints, outbox and consumers, readers and UI. Read implementations, schemas, tests, configuration, callers and composition roots. Identify retries, failure, concurrency, migration, permissions, privacy and spend. For workload-sensitive choices carry the [workload envelope](../rules/design.md#workload-and-capacity) into the plan.
4. **Settle consequential semantics** before selection: transaction, security, financial and migration algorithms, permissions, idempotency and failure behavior. A Critical or High choice that cannot be settled makes the affected scope blocked by planning.

Depth follows risk, not file count. Record shared source facts once in the epic plan or `SOURCE-MAP.md` and let subtasks link the relevant part.

## The mechanism map

Before writing subtasks, name the current requirements and the target delta, or the justified unchanged disposition, for every affected owner. A summary of the code is not the requirement set. Then compare the existing implementation with the target and give each affected mechanism (a coherent unit such as "the writer-turn loop, its counters, limits and their tests") one disposition, tied to the requirements it serves:

- **Retain:** it already meets a target requirement. Name the requirement, consumer, protected capability or necessary boundary.
- **Remove:** it serves no target requirement: superseded code, duplicated state, unnecessary interfaces, unconsumed generality, obsolete tests. Keeping unnecessary machinery is what needs justification.
- **Modify:** it serves a requirement but contradicts or misses part of it. State the final shape and the observable outcome.
- **Add:** a required capability or guarantee nothing provides yet.

Every target requirement in scope ends up covered by a retained, modified or added mechanism, or is recorded as unverified with its verification owner.

Name three approaches (fix at the point of failure, work around it elsewhere, add an abstraction) and pick the direct fix unless one sentence says why it fails. Each fact gets one owner. Build a capability only for a consumer in this increment or an owner intent. Size the expected change with `pnpm repo:footprint --base <ref>`; positive net growth must earn its place against a smaller direct alternative, and the plan, not the developer, makes that case for new machinery.

## Dependencies and parallel dispatch

**Parallelism comes from independent mechanisms, never from splitting one mechanism by file.** Two subtasks are independent only when they share no mechanism, write path, generated or build output, lockfile, migration, package export, fixture, database schema, port, cluster resource or Git index, and neither needs the other's unmerged result. Settle shared types and contracts first, then dispatch the independent mechanisms together and run checks at the end ([verification](../rules/verification.md#test-levels-and-who-runs-what)). Some issues are serial, and that is healthy. Never split an atomic transaction, security, financial or migration boundary to create parallel work.

Map the issue graph in the epic plan before writing subtasks:

| Relationship          | Meaning                                                             |
| --------------------- | ------------------------------------------------------------------- |
| Source dependency     | A subtask in B needs an actual source postcondition from A          |
| Ownership collision   | A and B cannot write the same resource at once; either may go first |
| Acceptance dependency | B builds without A, but acceptance of B or the epic needs A         |
| Independent           | Separate worktrees can proceed safely                               |

Do not turn a collision into a direction or copy a total order the source does not require. Each issue records its real predecessors, the postcondition it releases, the mechanisms and shared resources it owns, collisions, the verification before its own merge, and the epic acceptance that stays open after it. Each selected issue has its own coordinator, branch and worktree under the [Git lifecycle](../rules/git-lifecycle.md#issue-branch-procedure). Where an architectural interface is genuinely uncertain and being wrong would mean redoing much of the batch, verify it early with a thin end-to-end path while unrelated work proceeds.

## Verification plan

Plan verification by requirement statement ([tests are specification](../rules/verification.md#tests-are-specification)), using the [retirement table](../rules/verification.md#retiring-code-and-its-tests) for what goes. Every construction subtask runs `pnpm check:structure`. A subtask that implements statements names their IDs and writes or changes their specification tests before its production change; give the command, working directory, fixtures and the expected result before and after. Where its tests cannot pass until a later subtask lands, name that point and owner. Heavy verification belongs to the test lead and owner at its point.

## Issue record files and scale

A routine issue normally fits in `ISSUE.md` alone. A significant multi-subtask issue uses these files, and never empty ones:

| File                             | Contents                                                                                                                                      |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `ISSUE.md`                       | The issue record: outcome, authority, baseline, scope and exclusions, permissions, mechanism map, route to subtasks and verification, closure |
| `SUBTASKS.md`                    | The subtask index and [subtasks](#subtasks)                                                                                                   |
| `SOURCE-MAP.md`                  | Verified SHA, caller and data graph, source facts, named gaps; no dumps or chronology                                                         |
| `EXECUTION.md` / `INTERFACES.md` | Only when consequential algorithms or interfaces do not fit the subtasks or a specification                                                   |
| `VERIFICATION.md`                | The verification plan: commands, fixtures, negatives, owners and cleanup                                                                      |
| `PLAN.md`                        | Only a single current checkpoint: phase, blocker, next step, revision                                                                         |

**Seven subtasks per issue is a strong default.** Exceed it only when splitting would add coordination, break an atomic boundary or raise integration risk. A subtask is about 150 words. These are signals, not gates:

| Scale    | Design proposal documents / prose | Issue subtasks / documents / prose |
| -------- | --------------------------------- | ---------------------------------- |
| Small    | 1–4 / up to 15 KiB                | 1–2 / 1–3 / up to 8 KiB            |
| Standard | 4–8 / 15–50 KiB                   | 3–5 / 3–6 / 8–20 KiB               |
| Large    | 8–15 / 50–100 KiB                 | 6–7 / 6–8 / 20–35 KiB              |

Above the upper band, consolidate, simplify or split. Size is High only when it prevents reliable review, hides a decision, forces unbounded developer context or creates contradictory authority. When size matters to a verdict, measure at the exact SHA (`git ls-tree -rl <sha> -- <folder>`); never fabricate figures, pad, or fragment files to game a number.

## Subtasks

A subtask gives one developer a bounded **mechanism**: a coherent unit of behavior with its state, callers and tests. Inside it the developer reads everything relevant, designs the final form and chooses the implementation. Splitting one mechanism across subtasks by file makes each file grow its own guard for a shared invariant. A developer may not touch another subtask's mechanism or invent consequential semantics; a tech lead who cannot yet state the mechanism, its boundaries or a consequential algorithm marks the subtask blocked by planning.

A subtask is **Ready** when it states:

1. **Mechanism and outcome:** what the developer owns and the observable result.
2. **Starting points:** base SHA, verified paths and symbols, affected callers. These are where to start reading, not a limit.
3. **Requirements:** links to the requirement-set headings this mechanism serves, and the guarantees that must hold.
4. **Boundaries:** other subtasks' mechanisms not to touch, and each shared resource with its single owner (migrations, lockfile, package exports, workflow files, fixtures, ports, databases).
5. **Consequential algorithm, in full,** for transaction, security, financial or migration semantics: lock order, allowed states, compare-and-swap condition, idempotency, retry and replay. Otherwise "none".
6. **What disappears:** code, state, interfaces and tests expected to go.
7. **Tests:** the statement IDs whose specification tests the subtask writes or changes first, with command and working directory and a discriminating negative where one exists; or, for a subtask that implements no statement, the named downstream owner.
8. **Gate:** `pnpm check:structure`.
9. **Stop conditions:** the contradictions or unsafe states that end the work.

`SUBTASKS.md` format:

```text
# <issue ID> | subtasks
Base SHA: <inspected>; recheck before dispatch
Requirements: <target requirement set: links to owning headings>
Shared resources: <resource → owning subtask>
Order: T01, T02 in parallel → T03
```

```text
## T01 | <outcome> | READY / BLOCKED BY PLANNING / MERGED
Mechanism: <bounded mechanism owned>
Outcome: <observable result>
Requires: <predecessor evidence, or none>
Start from: <paths/symbols and affected callers>
Requirements: <requirement-set links and guarantees that must hold>
Boundaries: <other subtasks' mechanisms; shared resources and owners>
Algorithm: <consequential algorithm in full, or none>
Disappears: <what is removed>
Tests: <statement IDs; command and cwd; negative; or downstream owner>
Gate: pnpm check:structure
Stop: <conditions>
```

A client may attach its own dispatch metadata, such as a model identifier, beside the subtask.

**Example.** Mechanism: writer-turn limits (`agents/src/turn/`, `story-play/src/writing/policy.ts`) and their tests. Outcome: limits come from `WRITER_POLICY` alone. Disappears: the duplicate `{60,120}` and the `min()` reconciliation, unless a second real source exists. Boundary: workflow retry semantics belong to T02.

### Developer duties

1. **Verify the assignment:** selection, worktree, base, prerequisites and the named starting points.
2. **Read the requirements first.** Open the linked requirement headings in their specifications before assessing the mechanism; the subtask's summary is not that reading. Classify the work as a [requirements change or maintenance](../../WORKFLOW.md#two-kinds-of-change). If the requirements are missing, contradictory or stale for the subtask, or the subtask would change behavior they do not authorize, stop and report. Do not invent the requirement from the code.
3. **Read the whole mechanism and its external contract** before rewriting: purpose, callers, state, guarantees and tests. Never silently narrow behavior, remove failure handling, or weaken security, financial, durability or recovery guarantees to get smaller code.
4. **Design its final form, then change it in place.** Remove superseded code, duplicated state, unused interfaces and obsolete tests within the mechanism. Follow [code quality](../rules/code-quality.md) and the matching stack file.
5. **Specify before building.** Write or change the specification tests for the subtask's statement IDs and run them: they fail before your production change and pass after. Do not edit a specification test of a statement the subtask does not change; if one blocks you, stop and report.
6. **Keep the gate green.** Run `pnpm check:structure` while building and before handoff; fix what it shows in the code. Never edit quality controls, split cohesive files, hide logic or delete needed tests to satisfy a number. Run the subtask's tests.
7. **Stay inside the mechanism.** Ordinary local type, import and fixture repairs are in scope. If the subtask omits a consequential contract, or the source contradicts it, stop and report. An unexpected local failure gets one focused diagnosis and one materially changed retry.

A developer never spawns other agents, stages or commits in a shared checkout, merges, reads secrets, makes paid calls or performs destructive operations.

### Subtask verification record

```text
<subtask ID> | PASS / FAIL / NOT RUN | achieved outcome
Changed: <paths>; worktree/commit or none
Removed: <code, state, interfaces, tests removed, and why>
Kept despite expectation: <what stayed and why, or none>
Gate: pnpm check:structure <exit and notable magnitude changes>
Tests: <statement IDs; command; failed before, passed after; negative; or NOT RUN with reason>
Docs: <requirement owners read; unchanged or delta; or blocker>
Blocker: <precise contradiction and smallest reproducer, or none>
```

Keep raw logs out. Never report an unrun check as PASS; source inspection is not a test result. Report the model and cost when the client can observe them, otherwise "unknown".

## Artifact handoff

When the assigned designer, tech lead or reviewer cannot write to the repository, deliver a complete scoped artifact for the integrator. For read-only ChatGPT edits the default is the downloadable Python helper in [the client adapter](../../CHATGPT.md#delivering-repository-edits); that adapter owns the commands and refusal rules. Other clients may use an inline artifact, ZIP or patch. State repository, base branch and full SHA, target branch, scope, additions, modifications, explicit removals, assumptions, validation actually run and limitations.

The integrator verifies the target branch and affected paths. A moving tip, unrelated commits and nonoverlapping edits in the same file are not reasons to refuse; actual overlap, ambiguity, lost authority or semantic drift are. Preserve unrelated work, apply only authorized edits, run focused checks, commit under policy and report the resulting SHA. An artifact is not integration, approval or permission for live operations.

At a meaningful interruption, update the issue's `PLAN.md` checkpoint if it has one: phase, files, checks, open issue, next step and revision. It is not a diary.
