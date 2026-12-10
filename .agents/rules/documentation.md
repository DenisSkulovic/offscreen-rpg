# Documentation and discovery maintenance

**Owns:** authority, current-state editing, semantic quality and maintenance of repository documentation, including documentation-only Changes. The [navigation standard](../references/documentation-navigation-standard.md) owns retrieval structure; [repository structure](../../REPOSITORY-STRUCTURE.md) owns placement and retirement; the [planner standard](../references/planner-investigation-standard.md#packet-files-and-submission-scale) owns packet files and scale.

## Documentation is the product bible

Product docs own intended behavior, rights and acceptance. Technical docs own system-wide and cross-package guarantees: identity, authority, failure and retry, concurrency and cost. Each package owns its local requirements in its [requirement set](#requirement-sets). Code, tests and evidence describe realization, not authority. The binding order and the two legitimate classes of change are the [requirements law](../../AGENTS.md#requirements-are-the-authority-code-is-an-artifact). A green suite with materially stale permanent owners is not successful delivery.

Promote owner-accepted meaning into its canonical heading, even before code exists, and distinguish the selected future from what is implemented and proven. Unratified ideas stay in the Design. Path placement grants no authority. For a settled defect, cite the accepted contract, repair the code and reconcile realization, maps, STATUS and evidence; do not rewrite unchanged intent to announce a passing test. If implementation contradicts authority, return the exact file, symbol, conflict and negative case to the owner or planner.

## Requirement sets

Requirements are the reference point of engineering here. Code, designs and plans are replaceable; the requirement set says why each of them exists. Every meaningful boundary (the product, a cross-package interaction, a package, a mechanism with its own consumers) has one discoverable requirement set, placed under [where requirements live](../../REPOSITORY-STRUCTURE.md#where-requirements-live). A shared obligation is stated once, by its owner, and linked from its dependents.

A requirement set states what must be true, independently of how the current code achieves it. Use these headings in this order, and leave out any that would be empty:

| Heading           | Holds                                                                                                                                                                        | Example                                                                                     |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Purpose           | What the boundary is for and who consumes it, in one or two sentences                                                                                                        | Execute one authorized model step for the agent turn.                                       |
| Required behavior | Capabilities, with their preconditions, observable result and failure behavior                                                                                               | A player can submit an available intention and the story continues.                         |
| Invariants        | Properties that hold in every applicable execution, including failure, retry and concurrency                                                                                 | An uncertain provider expense is never treated as zero.                                     |
| Bounds            | Quantitative requirements, each labelled **limit** (never exceeded) or **objective** (a measured target such as a percentile), with the workload, conditions and measurement | Limit: refuse a request above the size cap. Objective: p95 under 200 ms at the stated load. |
| Best effort       | The attempt, its resource bounds, its permitted failure and what it must never obstruct                                                                                      | A streaming preview is attempted; its failure never blocks execution or settlement.         |
| Not required      | Exclusions, and responsibilities that belong to another owner (linked)                                                                                                       | Operation opening and closure belong to Usage.                                              |

The headings say how strongly something must hold; each statement says what, functional or not. Security is usually an invariant, latency a bound, telemetry best effort.

- **Best effort is a bounded obligation,** not permission to do nothing. It does not justify persistence, retries, recovery or delivery guarantees it does not require.
- **A non-requirement gets no implementation,** unless another requirement needs the supporting mechanism.
- **Quantify where it is consequential and feasible.** Do not invent numbers to fill a heading; an unknown bound that matters gets a Needs clarification note. An objective is met by design and measurement, not by enforcement machinery that a limit would need.
- **A requirement is not its policy, mechanism, configuration or evidence.** "Execution cannot consume unbounded resources" is a requirement; a maximum duration chosen to satisfy it is policy; a native timer is mechanism; the deployed value is configuration; a test showing expiry is evidence. Record a selected policy value beside the requirement it serves, labelled as policy, and keep it until it is changed with evidence through its owner. A value is itself a requirement only when it carries a contractual, regulatory, security or financial limit.
- **Write observable, verifiable statements** with their scope and conditions, and link shared obligations to their owner. A public or persisted contract that consumers rely on (an exported API, a wire or storage format, a user-facing capability) is a requirement. Internal functions, classes, interfaces, folders, helper choices and component counts are not. Specifying those would make a simplification rewrite the requirements without any change in what the system must do.
- **Keep intent, realization and proof apart.** A statement is selected intent; mark one that is not built yet `(not built)`. Whether it is proven belongs under the package's known gaps or in evidence. Design rationale belongs to decisions or the Design, structure to the source map, receipts and test counts to evidence.

**Where requirements come from:** product intent, consumer needs, owner decisions, external and persisted contracts, and required production safeguards (security, privacy, financial integrity, durability, recovery, operability, capacity). Existing code, tests and earlier designs are evidence for discovering requirements, not their source: do not promote a behavior into a requirement because it exists. A missing or incomplete set is not permission to delete undocumented behavior or an intended capability either. Keep the behavior, note the gap as Needs clarification, and settle it with the owner of that kind of requirement ([work authority](work-authority.md)) before changing it.

**Changing a set.** A proposed change lives in its Design or Change until accepted. Acceptance replaces the affected statements in their canonical owners before production implementation of that change. Construction does not start while an accepted requirement exists only in the Design. Changes to product behavior, intended capabilities, guarantees and external or persisted contracts need the owner. A planner may add a derived local requirement only when it is a necessary consequence of an accepted requirement, an applicable external constraint or a justified operational need; an implementation technique or precaution does not become a requirement because the current code relies on it. Never remove a requirement in order to justify removing its implementation.

## Current state, not an edit log

**Edit the owning statement in place, in every iteration.** This applies to everything maintained: `docs/`, rules, runbooks, READMEs, source comments, active Designs and convergence documents, author defenses, decision tables and every Change packet, even between closely spaced review passes. When a fact or decision changes, find its current owner, replace the affected sentences, tables, examples, diagrams, commands and tests, reconcile dependents and delete what is now wrong.

- **Never** deliver an override appendix, supersession banner, "R2 overrides R1", "see the correction below", correction file or chain of amendments. A correction that only adds an overriding section or companion file is not a correction.
- **A reader must not reconstruct today's behavior** from a precedence chain of drafts, exceptions and supersessions. One coherent current candidate per selected evolution; it may link other coherent current owners.
- **A new material candidate** is distinguished from accepted authority and is not a dispatchable algorithm until ratified. Do not silently promote an amendment. Editorial consolidation is not ratification of changed meaning.
- **Git is the history.** Use a full-SHA path link when provenance matters. Real research, rejected alternatives with lasting lessons, measured results, unique counterexamples, committee verdicts and execution receipts are evidence: keep them in clearly labeled history, research or evidence locations, or promote unique knowledge to its permanent owner. Historical verdicts stay bound to their revision; they are not edited to match a new candidate and do not carry over automatically. Keep stable finding IDs and current dispositions in one concise existing review record when needed; no amendment ledger that mirrors Git.
- **Every maintained file has one purpose,** one audience, a clear owner and an entry route. A summary may repeat a critical invariant briefly; never copy a whole contract into another active file. New files need a distinct responsibility or genuine evidence, not reluctance to edit. Split by responsibility and reader, not character count.

Existing archives are historical and are not retroactively reformatted.

| Reject                                                                                | Accept                                                                                      |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| "R4 says 900s. R5 overrides R4 to 1500s. Repair17 suspends R5."                       | One current deadline table with unit, owner and arithmetic; prior revisions linked by SHA.  |
| "The old plan is superseded" appended below an unchanged algorithm.                   | Replace the algorithm and its caller, test, card and proof references.                      |
| SOURCE-MAP grows by appending every grep and repair citation.                         | Current caller → callee → invariant → edit/test rows, inspected SHA, named gaps.            |
| Exact safety and failure proof replaced by "use best practices" to hit a word target. | Keep authority, custody, failure semantics and negatives; remove only noise and redundancy. |

## Local maintenance annotations

Keep ordinary Markdown and one owner per claim. Distinguish accepted intent from proposed meaning; examples, historical decisions and observed realization are evidence, not authority. A historical PASS does not certify current source. Mixed-standing pages name the governing scope before the affected claim.

A short searchable blockquote may flag a genuinely unresolved problem that cannot be corrected in the authorized scope, with the reason and a link to the owning heading or Design. It is never an amendment or a substitute for an edit that can be made now:

> **Wiki: Needs tracing.** The previous implementation is retired; verify its exact historical guarantee before changing the selected target. See [documentation navigation](../references/documentation-navigation-standard.md).

Useful labels: Needs clarification, Needs tracing, Needs design, Needs rework, Potential contradiction, Outdated. No frontmatter, inline IDs, registry, parser or universal banners. A note cannot revoke a guarantee or authorize a feature. Current authority uses live relative links; history uses verified full-SHA links ([contract dependencies](../references/documentation-navigation-standard.md#contract-dependencies)).

## Hard failure modes

Reject stale or contradictory permanent authority, silent policy changes to match code, unique constraints lost in restructuring, and Done without impact reconciliation. A living document that needs an override chain to recover its meaning is incomplete work. A documentation-only Change preserves intended meaning or explicitly ratifies a change; link checks alone do not establish correctness. Required proof that is NOT RUN is not PASS or Done.

## Documentation-only Changes

A documentation Change has one bounded canonical-text outcome, the exact affected headings, a before/after claim map, the known dependents and a falsifying counterexample. Brainstorming, a benchmark run, a typo or an unratified policy choice is not a Change; a newly found requirement stays Proposed until the owner ratifies it. If documentation work reveals a needed executable change, return it to the planner as separate scope.

Every material Change fills the template's `planned-impact.v1` table before Ready: **Product, Technical, Code, Related** rows, each changed with its owner or unchanged with a concrete reason. A documentation Change records `Code | unchanged because no executable modifications are in scope; negative: ...`. Structural operations (`CREATE`, `SPLIT`, `MERGE`, `MOVE`, `RETIRE`, `NO-OP`) and the migration receipt follow the [CHANGE template](../skills/change-workflow/assets/CHANGE.md#document-shape). Proof is link and heading health, semantic before/after counterexamples and independent review of the normative meaning; do not invent code tests.

At closure compare the actual diff with the planned dispositions and complete the reconciliation ledger for every affected authority heading and known dependent: changed with owner and delta, or unchanged with a concrete reason, inspected revision, evidence tier, negative and map update. "Docs unaffected" alone is insufficient. Run [documentation reconciliation](../skills/documentation-reconciliation/SKILL.md) on changed or drifted owners only. New selected behavior is promoted before implementation commission; settled fixes and implementation improvements under unchanged requirements need no manufactured rewrite. The existing `planned-impact.v1` record names the class (requirements evolution or implementation improvement), the requirement owners actually read, and either the target delta or a concrete unchanged disposition. A missing or dishonest disposition is not Ready. Do not add a second specification form, and do not require a documentation diff for every code diff: class B changes code while the requirements stay valid.

## Source-adjacent retrieval maps: required when ownership is complex

For complex or high-traffic code, keep the nearest README current: source versus selected target, inspected revision and date, two to five useful starting symbols or paths, and requirement-set and test links, with any meaningful risk or counterexample. Use [layered retrieval](../references/documentation-navigation-standard.md#2026-11-12-explicit-layered-retrieval-contract-for-cheap-coding-agents) for long documents. Update the map when an owner, route, public export, schema, async or retry behavior or authority boundary changes; not for an irrelevant rename.

Knowledge-coverage review flags a new public route, exported contract, persisted entity, content package kind or command authority from the Git change inventory, and records its disposition: existing owner, new section, new owner, proposed design, task guide, or a reasoned no-op on the same line. An unlinked public endpoint still needs review. Use [navigation checks](../references/documentation-navigation-standard.md#maintenance-without-documentation-theater) when moving headings. A valid link does not prove the guarantee is still correct.

## Editorial craft

Every paragraph adds a distinct claim, rationale, exception, example or evidence. Define terms and units, and put authority, exceptions and ordering next to the rule. _Must_ binds, _may_ permits without authorizing live action, _should_ recommends; a modal or quantity change that alters selected meaning needs ratification. Date measured results.

Product prose explains the player or operator promise, agency, consequences and unacceptable surprise. Technical prose explains the exact guarantee, why it exists, the owned state and revision, and a normal and negative trace when complexity warrants. Delete slogans, repeated disclaimers, invented detail and obsolete instructions. Ask whether a fresh reader could infer the wrong behavior.

## One explanation, several useful levels

| Changed information                      | Maintained owner                                                  |
| ---------------------------------------- | ----------------------------------------------------------------- |
| Product purpose, behavior and rights     | Existing product heading; root README only if orientation changes |
| Technical contract, state authority      | Existing technical heading, constrained by product                |
| A package's own requirements             | That package's requirement set                                    |
| Actual capability or test outcome        | STATUS and dated evidence with revision, environment and limits   |
| Current work                             | QUEUE, the selected Change or Task, optional checkpoint           |
| Code location or cross-file route        | Nearest source map, linking the contract                          |
| Non-obvious local invariant              | Comment beside the governing code                                 |
| Repeated operating mistake               | The existing agent rule or skill; one policy owner                |
| Human decision, alternatives and handoff | Session history; promote lasting meaning separately               |

Find the existing owner before creating one. Undertaking `OVERVIEW.md` is required when applicable; [workflow](../../WORKFLOW.md#3-undertaking-group-a-real-transformation) owns its progress and cadence.

## Keep the entry cheap

The root README orients; STATUS describes demonstrated reality; ROADMAP prioritizes; QUEUE alone selects global work ([work taxonomy](../../work/WORK-TAXONOMY.md)). Keep orientation around 200 words and a current checkpoint around 300, as signals, not caps. A coherent permanent contract can be long if it is owned and navigable; do not fragment files to game sizes. Session continuity follows [session minutes](session-minutes.md); history may record chronological corrections, unlike current instructions.

## Fresh-context discovery

Follow [mechanical retrieval](../references/documentation-navigation-standard.md#mechanical-retrieval-protocol-including-windows): name the uncertainty, locate the exact file, heading or symbol, narrow output, and expand only to the immediate caller or failure path. If output truncates, retrieve the missing range; never claim unseen text was inspected.

Distinguish designed, source-inspected, fixture-exercised, live-observed and human-accepted. Date monetary and runtime observations. In diagnosis separate proposal, committed state, evidence and final consumer input; state observation, inferred cause and a falsifying counterexample. Never commit secrets or player payloads.

For substantial navigation changes walk representative routes (product recap, next coding slice, failure and spend, an unrelated domain). Link health does not certify clarity. Documentation cannot repair confused code ownership.

## Reconciliation within authorized work

Normative requirement changes and realization reconciliation happen at different times. One authorized Change may contain both, in this order. It may not establish the requirement by editing it after the code, or leave it materially stale at closure.

**Before production implementation** of changed behavior (requirements evolution): write the accepted target into the canonical product, technical and package owners. A Design is not implementation-ready, and construction does not start, while an accepted requirement still lives only in the Design. Proposed text stays proposed until its owner accepts it.

**After implementation**, reconcile realization, evidence, source maps, known gaps and dependents. That pass records what was built and proved. It does not establish the requirement. For a settled defect or an implementation improvement under unchanged requirements, keep the contract, cite it, and add or adjust proof. For an internal structural move, confirm the requirements are unchanged and reconcile the moved responsibility.

A missing, empty or dishonest reconciliation ledger is not Done. Classify consequences under [review policy](review-policy.md). Passing tests do not waive a stale normative requirement.
