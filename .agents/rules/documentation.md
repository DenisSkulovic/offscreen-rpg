# Documentation and discovery maintenance

**Owns:** authority, the requirement-set shape, current-state editing, page structure, retrieval, semantic quality and maintenance of repository documentation, including documentation issues. **Does not own:** placement and retirement ([repository structure](../../REPOSITORY-STRUCTURE.md)), issue record files and scale ([planning](../references/planning.md#issue-record-files-and-scale)), or what `docs/` must hold ([documentation requirements](../../docs/REQUIREMENTS.md)).

## Documentation is the product bible

Product docs own intended behavior, rights and acceptance; [product documentation](product-documentation.md) owns their document types, boundaries and compliance audit. Technical docs own system-wide and cross-package guarantees: identity, authority, failure and retry, concurrency and cost; [technical documentation](technical-documentation.md) owns their document types, boundaries and compliance audit. [Operations documentation](operations-documentation.md) owns runbooks and contributor guides. What every page under `docs/` must be is stated once, as the [documentation requirements](../../docs/REQUIREMENTS.md) with their specification tests; the type rules are the practice of meeting them. Each package owns its local requirements in its [requirement set](#requirement-sets). Code, tests and evidence describe realization, not authority. The binding order and the two legitimate classes of change are the [requirements law](../../AGENTS.md#requirements-are-the-authority-code-is-an-artifact). A green suite with materially stale permanent owners is not successful delivery.

Write owner-accepted meaning into its owning heading, even before code exists (that is the baseline), and distinguish the selected future from what is implemented and proven. Ideas not yet approved stay in the design proposal. Path placement grants no authority. For a settled defect, cite the accepted contract, repair the code and reconcile realization, maps, STATUS and evidence; do not rewrite unchanged intent to announce a passing test. If implementation contradicts authority, return the exact file, symbol, conflict and negative case to the owner or tech lead.

## Requirement sets

Requirements are the reference point of engineering here. Code, designs and plans are replaceable; the requirement set says why each of them exists. Every meaningful boundary (the product, a cross-package interaction, a package, a mechanism with its own consumers) has one discoverable requirement set, placed under [where requirements live](../../REPOSITORY-STRUCTURE.md#where-requirements-live). A shared obligation is stated once, by its owner, and linked from its dependents.

A requirement set states what must be true and, for a package or app, which parts it is made of. It is written as the target, never as a description of the current code. Use these headings in this order, and leave out any that would be empty:

| Heading           | Holds                                                                                                                                                                           | Example                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Purpose           | What the boundary is for and who consumes it, in one or two sentences                                                                                                           | Execute one authorized model step for the agent turn.                                       |
| Required behavior | Capabilities, with their preconditions, observable result and failure behavior                                                                                                  | A participant can submit an available intention and the story continues.                    |
| Services          | For a unit with server-side logic: each service, its one responsibility, its statements and the services it may call ([service list](service-structure.md#the-service-list))    | `AttemptService` reserves, authorizes and releases one provider call.                       |
| Files             | For a package or app: every folder with what it may import, and every source file with its job and what it must not hold ([file list](service-structure.md#the-file-list))      | `accounts/account.rules.ts` decides whether a payer may spend; it reads nothing.            |
| Owned data        | For a unit that persists state: what it is the authority for, identity, integrity rules, lifecycle and retention, the access paths it must serve, and any read access it grants | A revision is never deleted while a later revision is based on it.                          |
| Invariants        | Properties that hold in every applicable execution, including failure, retry and concurrency                                                                                    | An uncertain provider expense is never treated as zero.                                     |
| Bounds            | Quantitative requirements, each labelled **limit** (never exceeded) or **objective** (a measured target such as a percentile), with the workload, conditions and measurement    | Limit: refuse a request above the size cap. Objective: p95 under 200 ms at the stated load. |
| Best effort       | The attempt, its resource bounds, its permitted failure and what it must never obstruct                                                                                         | A streaming preview is attempted; its failure never blocks execution or settlement.         |
| Not required      | Exclusions, and responsibilities that belong to another owner (linked)                                                                                                          | Operation opening and closure belong to Usage.                                              |

The headings say how strongly something must hold; each statement says what, functional or not. Security is usually an invariant, latency a bound, telemetry best effort.

**Statement IDs.** In a component requirement set, each statement under Required behavior, Owned data, Invariants, Bounds (limits and objectives) and Best effort carries a stable ID: the set's prefix, declared in its first line, and a number (`TV-7`). An ID is never renumbered or reused; a removed statement takes its ID with it. Purpose, policy values, Not required and Needs clarification notes carry none. Specification tests name the IDs they prove, so each statement can be traced to its tests and each test to its statements ([tests are specification](verification.md#tests-are-specification)).

**Verification method.** A statement is verified by a specification test unless it says otherwise with `(inspection)`, `(analysis)` or `(demonstration)`. A statement no method can check is not yet a requirement.

**Owned data.** Tables are private to the unit that owns them ([stack data](stack-data.md)), but the data is not an internal detail: it outlives the code, it is a contract with every later version of the unit, with migrations, backup, erasure and capacity. The set states what must hold about the data, not its layout. The exact tables and columns are the interface specification: the unit's schema module and its migrations, linked, never copied into prose. The load the access paths may put on the database (rows per operation, reads per request) goes under Bounds. A read-only join another unit may make is a contract and is stated here; otherwise other units use the owner's exports.

- **Best effort is a bounded obligation,** not permission to do nothing. It does not justify persistence, retries, recovery or delivery guarantees it does not require.
- **A non-requirement gets no implementation,** unless another requirement needs the supporting mechanism.
- **Quantify where it is consequential and feasible.** Do not invent numbers to fill a heading; an unknown bound that matters gets a Needs clarification note. An objective is met by design and measurement, not by enforcement machinery that a limit would need.
- **A requirement is not its policy, mechanism, configuration or evidence.** "Execution cannot consume unbounded resources" is a requirement; a maximum duration chosen to satisfy it is policy; a native timer is mechanism; the deployed value is configuration; a test showing expiry is evidence. Record a selected policy value beside the requirement it serves, labelled as policy, and keep it until it is changed with evidence through its owner. A value is itself a requirement only when it carries a contractual, regulatory, security or financial limit.
- **Write observable, verifiable statements** with their scope and conditions, and link shared obligations to their owner. A public or persisted contract that consumers rely on (an exported API, a wire or storage format, a user-facing capability) is a requirement. A package's **declared public surface** is such a contract: its requirement set names what each `package.json` `exports` entry exposes, including a name designed for a known next consumer that nothing imports yet. Such a name is marked `(not built)` while it is not exported; a code comment is not where intent about an interface is kept. So are the parts a package is made of: its [services](service-structure.md#the-service-list) and its [folders and files](service-structure.md#the-file-list), each with its job, dependencies and what it must not hold. What is inside one file (private functions, local types, the order of private steps) is not.
- **Keep intent, realization and proof apart.** A statement is selected intent; mark one that is not built yet `(not built)`. Whether it is proven belongs under the package's known gaps or in evidence. Design rationale belongs to ADRs or the design proposal, structure inside a package to its [file list](service-structure.md#the-file-list), verification records and test counts to evidence.

**Where requirements come from:** product intent, consumer needs, owner decisions, external and persisted contracts, and required production safeguards (security, privacy, financial integrity, durability, recovery, operability, capacity). Existing code, tests and earlier designs are evidence for discovering requirements, not their source: do not promote a behavior into a requirement because it exists. A missing or incomplete set is not permission to delete undocumented behavior or an intended capability either. Keep the behavior, note the gap as Needs clarification, and settle it with the owner of that kind of requirement ([work authority](decision-rights.md)) before changing it.

**Changing a set.** A proposed change lives in its design proposal or issue record until baselined. Acceptance replaces the affected statements in their canonical owners before production implementation of that change, and their specification tests change next, still before production code ([order of work](verification.md#tests-are-specification)). Construction does not start while an accepted requirement exists only in the design proposal. Changes to product behavior, intended capabilities, guarantees and external or persisted contracts need the owner. The tech lead may add a derived local requirement only when it is a necessary consequence of an accepted requirement, an applicable external constraint or a justified operational need; an implementation technique or precaution does not become a requirement because the current code relies on it. Never remove a requirement in order to justify removing its implementation.

## Current state, not an edit log

**Edit the owning statement in place, in every iteration.** This applies to everything maintained: `docs/`, rules, runbooks, READMEs, source comments, active design proposals, self-reviews, decision tables and every issue record, even between closely spaced review passes. When a fact or decision changes, find its current owner, replace the affected sentences, tables, examples, diagrams, commands and tests, reconcile dependents and delete what is now wrong.

- **Never** deliver an override appendix, supersession banner, "R2 overrides R1", "see the correction below", correction file or chain of amendments. A correction that only adds an overriding section or companion file is not a correction. A decision record's status line is not a banner: records are immutable and follow [decision records](decision-records.md#lifecycle).
- **A reader must not reconstruct today's behavior** from a precedence chain of drafts, exceptions and supersessions. One coherent current candidate per selected increment; it may link other coherent current owners.
- **A new material candidate** is distinguished from accepted authority and is not a dispatchable algorithm until approved. Do not silently promote an amendment. Editorial consolidation is not approval of changed meaning.
- **Git is the history.** Use a full-SHA path link when provenance matters. Real research, rejected alternatives with lasting lessons, measured results, unique counterexamples, review verdicts and verification records are evidence: keep them as records where [artifacts](../../WORKFLOW.md#artifacts) places them, or move unique knowledge to its maintained owner. Historical verdicts stay bound to their revision; they are not edited to match a new candidate and do not carry over automatically. Keep stable finding IDs and current dispositions in one concise existing review record when needed; no amendment ledger that mirrors Git.
- **Every maintained file has one purpose,** one audience, a clear owner and an entry route. A summary may repeat a critical invariant briefly; never copy a whole contract into another active file. New files need a distinct responsibility or genuine evidence, not reluctance to edit. Split by responsibility and reader, not character count.

Records are not reformatted to look current.

| Reject                                                                                | Accept                                                                                      |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| "R4 says 900s. R5 overrides R4 to 1500s. Repair17 suspends R5."                       | One current deadline table with unit, owner and arithmetic; prior revisions linked by SHA.  |
| "The old plan is superseded" appended below an unchanged algorithm.                   | Replace the algorithm and its caller, test, subtask and verification references.            |
| SOURCE-MAP grows by appending every grep and repair citation.                         | Current caller → callee → invariant → edit/test rows, inspected SHA, named gaps.            |
| Exact safety and failure proof replaced by "use best practices" to hit a word target. | Keep authority, custody, failure semantics and negatives; remove only noise and redundancy. |

## Local maintenance annotations

Keep ordinary Markdown and one owner per claim. Distinguish accepted intent from proposed meaning; examples, historical decisions and observed realization are evidence, not authority. A historical PASS does not certify current source. Mixed-standing pages name the governing scope before the affected claim.

A short searchable blockquote may flag a genuinely unresolved problem that cannot be corrected in the authorized scope, with the reason and a link to the owning heading or design proposal. It is never an amendment or a substitute for an edit that can be made now:

> **Needs tracing.** The previous implementation is retired; verify its exact guarantee before changing the selected target.

Useful labels: Needs clarification, Needs tracing, Needs design, Needs rework, Potential contradiction, Outdated. No frontmatter, inline IDs, registry, parser or universal banners. A note cannot revoke a guarantee or authorize a feature. Current authority uses live relative links; history uses verified full-SHA links.

## Hard failure modes

Reject stale or contradictory permanent authority, silent policy changes to match code, unique constraints lost in restructuring, and Done without impact reconciliation. A living document that needs an override chain to recover its meaning is incomplete work. A documentation issue preserves intended meaning or records an approved change; link checks alone do not establish correctness. Required proof that is NOT RUN is not PASS or Done.

## Documentation issues

A documentation issue has one bounded outcome in maintained text, the exact affected headings, a before/after claim map, the known dependents and a falsifying counterexample. Brainstorming, a benchmark run, a typo or a policy choice not yet approved is not an issue; a newly found requirement stays Proposed until its owner approves it. If documentation work reveals a needed executable change, return it to the tech lead as separate scope.

Every material issue fills the **specification impact** table of the [issue record](../skills/issue-workflow/assets/issue-record.md#specification-impact) before Ready: product, system, component and related rows, each changed with its owner or unchanged with a concrete reason. A documentation issue also lists each file operation (create, split, merge, move, retire) with the old and new heading and the meaning the moved text must keep. Proof is link and heading health, before/after counterexamples of meaning, and independent review of the normative meaning; do not invent code tests.

At closure compare the actual diff with the planned dispositions and complete the closure reconciliation for every affected heading and known dependent: changed with owner and delta, or unchanged with a concrete reason, with the inspected revision, evidence, negative case and map update. "Docs unaffected" alone is insufficient. Run [documentation reconciliation](../skills/documentation-reconciliation/SKILL.md) on changed or drifted owners only. New behavior is baselined before the implementing issue is selected; settled fixes and implementation improvements under unchanged requirements need no manufactured rewrite. The specification impact table names the [kind of change](../../WORKFLOW.md#two-kinds-of-change) (requirements change or maintenance), the requirement owners actually read, and either the target delta or a concrete unchanged disposition. A missing or dishonest disposition is not Ready. Do not add a second specification form, and do not require a documentation diff for every code diff: maintenance changes code while the requirements stay valid.

## Source-adjacent retrieval maps: required when ownership is complex

For complex or high-traffic code, keep the nearest README current: source versus selected target, inspected revision and date, two to five useful starting symbols or paths, and requirement-set and test links, with any meaningful risk or counterexample. Long documents follow [page structure](#page-structure). Where the unit has a [file list](service-structure.md#the-file-list), that list is the map: the README keeps only the starting symbols, the links and the known risks. Update the map when an owner, route, public export, schema, async or retry behavior or authority boundary changes; not for an irrelevant rename.

Knowledge-coverage review flags a new public route, exported contract, persisted entity, content package kind or command authority from the Git change inventory, and records its disposition: existing owner, new section, new owner, proposed design, task guide, or a reasoned no-op on the same line. An unlinked public endpoint still needs review. Run `pnpm docs:check` when moving headings. A valid link does not prove the guarantee is still correct.

## Page structure

- A unique descriptive H1, meaningful stable H2 and H3 headings, and a short opening that says what the page owns. No universal frontmatter or copied tables of contents.
- **The first screen** of a long or heavily used page states its ownership, the most consequential fact or risk, current versus selected future, two to five exact starting paths, symbols or headings, and when to read further.
- Keep exceptions, failure behavior, identity and ordering beside the rule they qualify. Link the exact governing heading with the reason; repeat a critical local warning only when necessary.
- Split by owner, audience, revision cadence or meaning, never by size alone. A coherent long specification with precise sections beats a missing one and thirty source reads.
- Distinguish designed, source-inspected, fixture-tested, live-observed and human-accepted; date or pin the revision when it matters.
- Source files get a comment beside a surprising invariant, not banners. A short top-of-file comment only where a module's responsibility or trap is otherwise hard to discover; maps live in the nearest README.

[Diátaxis](https://diataxis.fr/), [Google heading guidance](https://developers.google.com/style/headings) and [cross-reference guidance](https://developers.google.com/style/cross-references) are useful references, not mandatory folder trees.

**Navigation route.** README → [docs router](../../docs/README.md) → product or [system requirements](../../docs/system/README.md) → exact heading → named source or test. Selected implementation starts from its issue record, not from browsing. Do not open every router in sequence.

## Contract dependencies

A heading named `Contract dependencies` lists binding review edges, not "see also". Each row on the dependent page points to the governing heading with a relation: `depends-on`, `constrained-by` or `co-change`. A technical claim can be constrained by a product requirement; a product requirement is not governed by a technical page. Ordinary see-also, evidence or example links create no review obligation. An empty reverse lookup means no known route, not proof of safety. Include affected known dependents in the issue's closure reconciliation.

## Editorial craft

Every paragraph adds a distinct claim, rationale, exception, example or evidence. Define terms and units, and put authority, exceptions and ordering next to the rule. _Must_ binds, _may_ permits without authorizing live action, _should_ recommends; a modal or quantity change that alters approved meaning needs owner approval. Date measured results.

Product prose explains the participant or operator promise, agency, consequences and unacceptable surprise. Technical prose explains the exact guarantee, why it exists, the owned state and revision, and a normal and negative trace when complexity warrants. Delete slogans, repeated disclaimers, invented detail and obsolete instructions. Ask whether a fresh reader could infer the wrong behavior.

## One explanation, several useful levels

| Changed information                      | Maintained owner                                                  |
| ---------------------------------------- | ----------------------------------------------------------------- |
| Product purpose, behavior and rights     | Existing product heading; root README only if orientation changes |
| Technical contract, state authority      | Existing technical heading, constrained by product                |
| A package's own requirements             | That package's requirement set                                    |
| Actual capability or test outcome        | STATUS and dated evidence with revision, environment and limits   |
| Current work                             | QUEUE, the selected issue record, optional checkpoint             |
| A file's job, limits and dependencies    | The unit's `## Files` section                                     |
| A cross-package route                    | Nearest source map, linking the contract                          |
| Non-obvious local invariant              | Comment beside the governing code                                 |
| Repeated operating mistake               | The existing agent rule or skill; one policy owner                |
| Human decision, alternatives and handoff | Session minutes; promote lasting meaning separately               |

Find the existing owner before creating one. An initiative needs its brief (`INITIATIVE.md`); the [process model](../../WORKFLOW.md#work-items) defines it.

## Keep the entry cheap

The root README orients; STATUS describes demonstrated reality; ROADMAP prioritizes; QUEUE alone selects global work ([work items](../../WORKFLOW.md#work-items)). Keep orientation around 200 words and a current checkpoint around 300, as signals, not caps. A coherent permanent contract can be long if it is owned and navigable; do not fragment files to game sizes. Session continuity follows [session minutes](session-minutes.md); history may record chronological corrections, unlike current instructions.

## Fresh-context discovery

Name the uncertainty, locate the exact file, heading or symbol, narrow the output, and expand only to the immediate caller or failure path.

- Known route: open that heading. Unknown question: search headings in `docs/` with `rg -n '^#{1,4} '`, then read the matching section. For what is built, open STATUS or the source.
- Use `rg --files` and the first ~20 lines of a file before reading it whole; `rg -n -C 5 'Symbol' <files>` for code, then its immediate callers and tests. In PowerShell: `Get-Content <path> -TotalCount 20`, then `Get-Content <path> | Select-Object -Skip N -First M`.
- If output truncates, retrieve the missing range; never claim unseen text was inspected.
- Do not preload the whole documentation tree, session history or engineering guides when the task already settles the decision.

Distinguish designed, source-inspected, fixture-exercised, live-observed and human-accepted. Date monetary and runtime observations. In diagnosis separate proposal, committed state, evidence and final consumer input; state observation, inferred cause and a falsifying counterexample. Never commit secrets or participant payloads.

For substantial navigation changes walk representative routes (product recap, next coding slice, failure and spend, an unrelated domain). Link health does not certify clarity. Documentation cannot repair confused code ownership.

## Reconciliation within authorized work

Normative requirement changes and realization reconciliation happen at different times. One issue may contain both, in this order. It may not establish the requirement by editing it after the code, or leave it materially stale at closure.

**Before production implementation** of changed behavior (a requirements change): write the accepted target into the product, system and component specifications. A design proposal is not Ready for construction while an accepted requirement still lives only in the proposal. Proposed text stays proposed until its owner accepts it.

**After implementation**, reconcile realization, evidence, source maps, known gaps and dependents. That pass records what was built and proved. It does not establish the requirement. For a settled defect or an implementation improvement under unchanged requirements, keep the contract, cite it, and add or adjust proof. An internal structural move starts in the package's file list; its behavioral requirements stay unchanged.

A missing, empty or dishonest reconciliation ledger is not Done. Classify consequences under [review policy](review-policy.md). Passing tests do not waive a stale normative requirement.
