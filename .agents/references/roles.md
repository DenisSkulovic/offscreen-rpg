# Roles | specialist roles, assignment and handoff

**Owns:** the specialist roles that work inside the process roles, how to choose and assign them, and what passes between them. **Does not own:** the process roles (owner, designer, tech lead, developer, coordinator, reviewer, test lead, integrator) and their approvals ([process model](../../WORKFLOW.md#roles-and-decision-rights)), or their decision rights ([decision rights](../rules/decision-rights.md)).

A **role** is a responsibility with a deliverable and decision rights. A **skill** is a method. A **session or subagent** is a context boundary. A **model or client** is a capability and cost choice. These are independent: one session may hold several roles in sequence, a role may use several skills, and loading a skill grants no authority.

## Choosing roles

One responsible agent handles a straightforward issue. Add a role only when its separate judgment would change the outcome, or its isolated context keeps noise out of the main session. Start with the role that owns the **next decision**, then add one reviewer for the **largest independent risk**.

| Situation                               | Roles                                                                                |
| --------------------------------------- | ------------------------------------------------------------------------------------ |
| UI is visually weak but behavior is set | Visual designer, then a visual reviewer; no backend role                             |
| The cause of a failure is unclear       | Source investigator; optionally a second investigator testing a competing hypothesis |
| SQL, retry or idempotency change        | Data or backend architect and a transaction reviewer, before the developer           |
| The API is already specified            | Developer, plus a test strategist when failure cases are material                    |
| Missing test coverage                   | Test strategist designs cases, developer implements, reviewer checks they can fail   |
| A broken documentation route            | Documentation maintainer alone, unless the underlying fact is disputed               |

## Specialist roles

Combine a role with a specialization rather than inventing a new role: a "test strategist for React async state" is the test strategist using [frontend engineering](../skills/frontend-engineering/SKILL.md).

| Role                          | Delivers                                                                                            | Method                                                                                                                                  |
| ----------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Product strategist            | Opportunity, user value, non-goals and trade-offs, independent of the current implementation        | Owner approves                                                                                                                          |
| Product requirements author   | Accepted participant behavior written as product requirements with examples and negative acceptance | [Documentation](../rules/documentation.md#requirement-sets)                                                                             |
| UX designer                   | Journeys, information architecture, states, flows and recovery                                      | `story-experience-design`                                                                                                               |
| Visual designer               | Typography, composition, responsive design language, component states                               | `ui-art-direction`                                                                                                                      |
| Accessibility reviewer        | Keyboard, focus, semantics, contrast and recovery, checked in a real browser                        | `frontend-engineering`                                                                                                                  |
| Source investigator           | One question answered from actual paths, symbols and behavior, with competing causes                | `codebase-investigation`; read-only                                                                                                     |
| Solution architect            | Ownership and interface options, failure semantics and costs; proposed technical requirements       | `architecture-boundary-review`, `api-contract-design`                                                                                   |
| Design reviewer               | The alternative and counterexample that could invalidate a design                                   | `design-review`; independent context                                                                                                    |
| Data architect                | Schema, identity, source of truth, revision and migration options                                   | `data-model-review`; owner approves the boundary                                                                                        |
| Transaction reviewer          | Race, lock, retry, idempotency and partial-failure analysis                                         | `transactional-correctness-review`                                                                                                      |
| Security and privacy reviewer | Authorization across identities, secrets, input trust and data exposure                             | `security-architecture-review`; no silent permission expansion                                                                          |
| Performance specialist        | The actual bottleneck, query, cache and async options, freshness and resource cost                  | `cache-performance-review`; no new infrastructure by default                                                                            |
| Observability specialist      | Diagnostic signals, traces, redaction and operability                                               | `observability-design-review`; telemetry is never story authority                                                                       |
| AI systems specialist         | The Storyteller's task contracts, retrieval, prompt boundaries and model evaluation                 | [storyteller-tuning](../skills/storyteller-tuning/SKILL.md), [spending](../project/spending.md); separate from the coding-agent harness |
| Test strategist               | Before code: success, rejection, edge and concurrency cases and the level each is proved at         | `test-strategy`; read-only                                                                                                              |
| Code reviewer                 | Findings against requirements, completeness and necessity in an actual diff                         | `diff-review`; independent context                                                                                                      |
| Documentation maintainer      | Navigation, single ownership and current facts in maintained documents                              | `documentation-reconciliation`                                                                                                          |
| Release reviewer              | Deployment, migration, rollback and production risk; never deploys by default                       | `release-readiness-review`                                                                                                              |

## Execution vehicle

| Need                                                     | Vehicle                                                  | Cost and risk                             |
| -------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------- |
| A specialist checklist, no independence needed           | A skill in the current session                           | The skill body, once                      |
| Noisy research where only a short finding matters        | A bounded read-only subagent                             | The subagent rereads files                |
| Independent judgment on a consequential design or result | An independent review context (a fresh session is one)   | A new context and some rediscovery        |
| Long independent workstreams                             | Separate sessions in separate worktrees, when authorized | Coordination overhead and merge conflicts |
| Specialists that must talk to each other                 | An agent team, only when explicitly authorized           | High token cost; fragile in some clients  |

**Native helpers** are agents a client defines for a bounded job. Each acts in a role above, or settles nothing:

- `developer` and `careful-engineer` are the developer, the second for a high-risk subtask.
- `design-reviewer` is the design reviewer, `test-strategist` the test strategist, and `boundary-reviewer` the code reviewer of one correctness-sensitive boundary.
- `failure-localizer` is the source investigator of one named failure.
- `economical-researcher` is the source investigator of one narrow question, or the developer or documentation maintainer of one small fix that is already decided.
- `documentation-integrator` is the documentation maintainer for one correction.
- `evidence-runner` runs one named command and reports its result; `utility-worker` does one mechanical chore. Neither judges, decides or fixes.

The native agent rosters are client-specific: [Claude Code](../../.claude/MODEL-POLICY.md), [Cursor](../../.cursor/MODEL-POLICY.md). A suggested extra role is not a launched agent, a purchase or a permission grant. Parallel dispatch and concurrent writes follow [coordination](coordination.md).

## Assignment brief

Give the receiving role only what it does not already know.

```text
ROLE: [role and stage, e.g. test strategist, before implementation]
QUESTION: [one question and the expected deliverable]
REQUIREMENTS: [product, system or component headings; the design proposal or issue if needed]
BASELINE: [revision inspected, observed behavior, or "not inspected"]
READ FIRST: [2-5 documents or symbols]
KNOWLEDGE: [an engineering guide section, when a consequential decision needs it]
PERMISSION: [read-only | documentation edits | scoped code edits | named checks]
DECIDES: [what this role settles; what stays with the owner or tech lead]
NOT IN SCOPE: [boundaries; no unrelated cleanup or provider spend]
STOP IF: [missing owner, contradiction, paid or unsafe action needed]
NEXT: [who consumes the result and what they need]
```

## Handoff report

```text
ROLE: [name]   STATUS: Done | Blocked | Needs owner decision
RESULT: [only what this role was authorized to settle]
EVIDENCE: [headings, source paths, revision, check results]
RATIONALE: [options considered, deciding constraints, what would reverse it]
ARTIFACT: [files, diff, test matrix or inline decision]
NEGATIVE CASE: [the most important unhappy path or disproof]
OPEN: [unknowns and who decides them]
NEXT: [the next role or task, its permission and expected output]
USAGE: [client usage if shown, otherwise "not measured"]; paid model provider calls: [none | authorized and reconciled | unknown]
```

A PASS in a handoff report is this role's verdict, not system correctness or owner acceptance.

## Returning work and disagreement

- **A contradiction in the input** goes back to the role that owns it, and dependent work pauses. Do not choose a new product direction, weaken acceptance or add agents to resolve it.
- **A bug** goes back to the developer who owns the code, with a concrete, testable counterexample.
- **An environment failure** goes back to whoever runs the environment, not to the designer.
- **Informal consultation** defaults to one review and one correction. Formal design and plan reviews follow the [review policy](../rules/review-policy.md).
- **A persistent disagreement** goes to the owner: the two competing views, the evidence that would decide between them, and one recommendation.

A role does not obtain Git write, test execution, browser actions, network access or model provider spend by being named; the assignment grants them. Prose rules are not deterministic controls: use tool permissions and read-only modes where the client offers them.
