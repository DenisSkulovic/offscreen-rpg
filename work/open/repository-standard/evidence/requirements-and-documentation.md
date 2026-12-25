# Requirement sets and documentation: what to standardise

Study of 2026-12-25, for the [repository standard epic](../EPIC.md). Read on `main` at about `d005de2ce6`, while other work changed the harness. "FACT" was read in a linked source or in our files (`path:line`). "JUDGMENT" is mine. No test, install or Docker run; `check-trace.ts` was run once, read-only.

## Verdict

The sets are strong exactly where a tool checks them, and they drift everywhere else. IDs, specification tests, file lists, service lists and test placement pass their blocking checks. What no tool checks has drifted: a set may leave a whole subject out in silence, so "no concurrency rule" and "nobody thought about it" look the same; there is no fixed place for the public surface, errors, configuration or the standard concerns; 291 of 1,911 statements are over 60 words and 74 over 100; history, approvals and test notes have leaked into normative text; and most statements are unreadable in an editor. The fix is small: one template in which **every heading is always present and says "None: reason" when empty**, one new `Interface` section, one `Concerns` table, a few statement limits, and a check that refuses the rest. Do not add rationale, priority or author fields, and do not move to a scenario format.

## Findings, by value

### 1. Silence is allowed, so missing aspects cannot be seen

- FACT: the rule says "leave out any that would be empty" ([template](../../../../.agents/skills/component-requirements/assets/REQUIREMENTS.md):10, skill `SKILL.md:118`).
- FACT: component specification practice fixes the outline and asks each entry to be answered. A data sheet always has ratings, operating conditions and characteristics with test conditions ([TI](https://ti.com/lit/SZZA036)). NASA's checklist asks for completeness across functions, performance, interfaces, environment, safety and security, with all interfaces defined and error detection and recovery stated ([SEH appendix C](https://www.nasa.gov/reference/appendix-c-how-to-write-a-good-requirement/)). ISO/IEC/IEEE 29148 lists interfaces, constraints, assumptions and dependencies, performance, quality attributes and verification (contents level only; full text not read). arc42's black box always names responsibility, interfaces, quality, location and open issues ([arc42 §5](https://docs.arc42.org/section-5/)). GitHub's Spec Kit marks edge cases, requirements and success criteria mandatory and marks unknowns `[NEEDS CLARIFICATION]` ([template](https://raw.githubusercontent.com/github/spec-kit/main/templates/spec-template.md)).
- FACT: `admin`, `stories` and `storyteller` declare tables (`src/db/`) and have no `Owned data`. `agents` answers telemetry under `Not required` (`packages/ai/agents/REQUIREMENTS.md:228`); 12 of 55 sets match no telemetry word at all (audit table).
- JUDGMENT: what others always record and we do not, in order of value: the interface as a list; errors a consumer can receive; settings read; a stated answer per quality concern; open questions in one place. Rationale, originator and priority ([Volere](https://www.cs.uic.edu/~i440/VolereTemplate.pdf)) we get from decision records, links and work items; adding them would double the text.

### 2. The public surface, errors and settings have no home

- FACT: surface lives under `Invariants` in some sets (`web/admin` ADW-32, 33; `web/authn` AW-27, 28) and under `Required behavior` in others. PRC-4 and BIL-28 name exact exports; SP-150 describes groups of exports without names; DS-42 lists some 166 component names inside one statement.
- FACT: SP-39 requires "one code from a closed set" and the set does not list it (`story-play/REQUIREMENTS.md:46`). Only `apps/api` has a code table (API-41, API-46).
- FACT: the API validates `REDIS_URL` with its own looser check, so it accepts a URL the Worker refuses (`packages/foundation/cache/README.md:53`). No set of the API's side had to name the settings it reads and who validates them.
- JUDGMENT: these three are the interface control part of a specification ([NASA IRD outline](https://www.nasa.gov/reference/appendix-l-interface-requirements-document-outline/)). List names and point at statements. Signatures stay with types, routes and statuses with `openapi.json`, columns with the schema, dependencies with the Services and Files lists and `package.json`. So no `Dependencies` section.

### 3. Statements carry many obligations

- FACT: median 32 words, 90th percentile 72, longest 297 (SP-96); STL-6 292, SP-62 275, STL-7 271. 923 are more than one sentence. Over 60 words: `usage` 27 of 67, `model-execution` 25 of 57, `story-play` 44 of 149, `admin` 14 of 32.
- FACT: [INCOSE](https://www.incose.org/) (as cited by our skill; PDF refused the fetch), [NASA](https://www.nasa.gov/reference/appendix-c-how-to-write-a-good-requirement/) and [EARS](https://alistairmavin.com/ears/) ask for one thought per statement, at most one trigger, one subject.
- FACT: of 64 random statements (seed 7) I graded 24 as failing, mostly on "one obligation" (list below).
- JUDGMENT: a test named `SP-96` can pass while half of SP-96 is wrong. A 60-word cap is a blunt but checkable proxy.

### 4. History, approvals and evidence sit inside normative text

- FACT: "approved by the owner" (`apps/api:170`, `story-play:216`, `tools/storyteller-publish:32`); "ratified" and "owner decision" (`document-collections:9, 39, 76`, `story-play:83`); dates (`usage:239`); "(unverified: not checked with a screen reader)" (`web/stories:78`, `web/story-play:74`); "(for SP-58)" notes (`cache:40`, `agents:116`); "recorded before creative defaults were removed (migration 0036)" (`storyteller` Bounds).
- FACT: [technical documentation](../../../../.agents/rules/technical-documentation.md) forbids standing in requirements. NASA asks to state the need, not the solution or its story.
- JUDGMENT: standing goes to the work item, evidence to `evidence/`, rationale to a decision record.

### 5. Shape differs where no check looks

- FACT: heading order or names differ in `apps/worker` (`## Sources`, `## Roles`), `ai/images` and `ai/model-execution` (Services before Required behavior; `## Image jobs`), `web/http` (Files after Bounds), `temporal-payloads` (Owned data before Services).
- FACT: opening lines come in four forms (`admin:3` "The requirement set of"; `storyteller:3`; `monitoring:3` "**Type:**"; `model-execution:3` with bullet lists). Two different units are titled "Images requirements".
- FACT: `infra/monitoring` states requirements with no IDs; `infra/host` is an unwritten placeholder.
- FACT: the documentation test's heading list lacks `Services` and `Files` (`docs/test/docs.check.ts`, `REQUIREMENT_SET_HEADINGS`), which [documentation](../../../../.agents/rules/documentation.md) lists.
- FACT: check report: 28 statements with neither test nor method; 26 where `(not built)` and the expected-failure tests disagree; 4 units without a set or link; 557 untraced tests in 25 units. All only reported, not blocking.

### 6. The text is hard to read and to review

- FACT: 808 lines are over 400 characters; 1,370 table rows over 200; the longest is 3,042 (`design-system`), 706 in a `storyteller` table. [Google](https://developers.google.com/style/tables) reserves tables for three or more short facts per item. [Semantic line breaks](https://sembr.org/) put each sentence on its own line without changing the rendered page. Prettier here uses `proseWrap: preserve`, so it keeps them.
- JUDGMENT: adopt one sentence per line inside statements and paragraphs, and cap table cells at 200 characters. Long content in a cell becomes a statement and the cell cites its ID. Reflow is mechanical; do it in its own commit per unit so `git blame` can skip it.

### 7. READMEs

- FACT: the source map is called "Source map", "Layout", "Source tree", "Files and tests" or "Where to look"; commands are under "Development", "Build and test", "Scripts", "Tests" or "Verification"; gaps under four titles. `foundation/config` and `tools/storyteller-publish` have no `##` heading. The rule says the Files list is the only map, yet 15 or more READMEs keep a map.
- JUDGMENT: fixed package README: intro, `## Using it`, `## Development`, `## Known gaps`. Requirements link in the first lines. No map. This is the how-to and explanation half of [Diátaxis](https://diataxis.fr/reference/); the set is the reference half.

### 8. Agent rules are long and repeat themselves

- FACT: the rules directory is 3,161 lines and 59,000 words; `AGENTS.md` alone is 188 lines and about 4,200 words, loaded every session. With `WORKFLOW`, `REPOSITORY-STRUCTURE`, references and skills the total is near 4,900 lines plus the new precision rule. (The brief's 6,700 was not reproduced.)
- FACT: a 2026 study found developer-written context files gave +2.4% task success (not significant), generated ones −0.5 to −2%, both about +20% cost; agents did follow specific instructions ([Gloaguen et al.](https://arxiv.org/html/2602.11988v3)). At 500 simultaneous instructions the best models kept about 68% ([IFScale](https://arxiv.org/abs/2507.11538)). [Claude Code](https://code.claude.com/docs/en/memory) asks for under 200 lines, concrete checkable instructions, no contradictions, and hooks for what must happen.
- FACT, repeats: the test-first order is stated in `AGENTS.md`, `test-driven-development.md`, `verification.md:24`, `documentation.md` and `WORKFLOW.md`; the requirements law in as many.
- FACT, contradictions:
  - `documentation.md:75` "No frontmatter, inline IDs, registry, parser" against the same file's mandatory statement IDs and `check-trace.ts`.
  - `documentation.md` "leave out any that would be empty" against the written "None: …" service answers (`pricing`, `cache`).
  - "approved by the owner on …" written in sets as required by the skill, against "no standing".
  - `REPOSITORY-STRUCTURE.md:59` prefers `REQUIREMENTS.md` and keeps three `CONTRACT.md`; `:52` also allows a `## Requirements` section in a README. Three homes for one format.
- FACT: `AH-33` caps session-start files at 200 lines, so the cap is met with very long lines. A line cap without a size cap measures the wrong thing.
- JUDGMENT: one rule, one owner, a link elsewhere. Cap `AGENTS.md` by words (for example 2,500) as well as lines. Replace "Keep orientation around 200 words … as signals, not caps" (`documentation.md:137`) with a cap or delete it. Put every mechanical rule in a check and shorten its prose to one line.

### 9. What the coding-agent spec tools do

- FACT: [OpenSpec](https://raw.githubusercontent.com/Fission-AI/OpenSpec/main/docs/concepts.md) keeps `Purpose`, `Requirements`, GIVEN/WHEN/THEN scenarios and change deltas, and no internal names; [Kiro](https://kiro.dev/docs/specs/) splits requirements, design and tasks; [DO-178C](https://en.wikipedia.org/wiki/DO-178C) splits high and low level requirements, flags derived ones and traces both ways.
- JUDGMENT: our specification tests already are the scenarios, and Services and Files are the low level. Copy the mandatory headings and the marked unknown; copy nothing else.

## Audit

Script output, not review. "Y" heading present, "-" absent. For the last six aspect columns: "G" it has its own heading or bold group, "s" only words in statements match, "-" no match; "s" is a rough keyword match and does not mean the aspect is covered. Exclusions is `Not required`. Policies are in `Bounds`. Statement form is prose with an ID everywhere except `monitoring` (no IDs) and `host` (none). "No proof" counts statements with neither test nor method.

| Set                                  | IDs | >60 words | Order       | Purp | Req | Svc | Files | Data | Inv | Bnd | BE  | Excl | Surface | Config | Errors | Telem | Authz | Concur | No proof |
| ------------------------------------ | --- | --------- | ----------- | ---- | --- | --- | ----- | ---- | --- | --- | --- | ---- | ------- | ------ | ------ | ----- | ----- | ------ | -------- |
| .agents                              | 36  | 3         | ok          | Y    | Y   | -   | -     | -    | Y   | Y   | Y   | Y    | s       | -      | s      | s     | s     | s      | 3        |
| apps/api                             | 82  | 7         | ok          | Y    | Y   | Y   | Y     | -    | Y   | Y   | -   | Y    | G       | G      | G      | G     | G     | G      | 0        |
| apps/web                             | 72  | 6         | ok          | Y    | Y   | -   | Y     | -    | Y   | Y   | Y   | Y    | s       | G      | G      | G     | G     | s      | 0        |
| apps/worker                          | 64  | 4         | moved+extra | Y    | Y   | Y   | Y     | -    | Y   | Y   | Y   | Y    | s       | G      | s      | G     | G     | s      | 0        |
| docs                                 | 67  | 1         | ok          | Y    | Y   | -   | -     | -    | Y   | -   | -   | Y    | s       | -      | s      | G     | s     | s      | 1        |
| infra/development                    | 28  | 8         | ok          | Y    | Y   | -   | -     | -    | -   | -   | -   | Y    | s       | s      | s      | -     | s     | G      | 0        |
| infra/host                           | 0   | 0         | ok          | -    | -   | -   | -     | -    | -   | -   | -   | -    | -       | -      | -      | -     | -     | -      | 0        |
| infra/images                         | 9   | 0         | ok          | Y    | Y   | -   | -     | -    | -   | -   | -   | Y    | s       | -      | -      | -     | s     | s      | 0        |
| infra/kind                           | 10  | 0         | ok          | Y    | Y   | -   | -     | -    | -   | Y   | -   | Y    | s       | -      | s      | G     | -     | -      | 0        |
| infra/kubernetes                     | 29  | 1         | ok          | Y    | Y   | -   | -     | -    | -   | Y   | -   | Y    | s       | -      | s      | s     | G     | G      | 0        |
| k8s/charts/storyhand                 | 23  | 2         | ok          | Y    | Y   | -   | -     | -    | -   | -   | -   | Y    | s       | s      | s      | s     | s     | s      | 0        |
| k8s/platform/gateway                 | 6   | 0         | ok          | Y    | Y   | -   | -     | -    | -   | -   | -   | Y    | s       | -      | -      | -     | -     | -      | 0        |
| k8s/platform/object-storage          | 9   | 0         | ok          | Y    | Y   | -   | -     | Y    | -   | -   | -   | Y    | -       | -      | s      | -     | s     | -      | 1        |
| k8s/platform/observability           | 7   | 0         | ok          | Y    | Y   | -   | -     | -    | -   | -   | -   | Y    | s       | -      | -      | s     | s     | -      | 2        |
| k8s/platform/postgres                | 15  | 0         | ok          | Y    | Y   | -   | -     | Y    | -   | Y   | -   | Y    | -       | -      | -      | -     | s     | G      | 1        |
| k8s/platform/rabbitmq                | 5   | 0         | ok          | Y    | Y   | -   | -     | -    | -   | -   | -   | Y    | -       | -      | -      | -     | s     | -      | 1        |
| k8s/platform/redis                   | 7   | 0         | ok          | Y    | Y   | -   | -     | -    | -   | -   | -   | Y    | s       | -      | s      | -     | s     | -      | 0        |
| k8s/platform/temporal                | 7   | 0         | ok          | Y    | Y   | -   | -     | -    | Y   | -   | -   | Y    | s       | -      | -      | -     | -     | -      | 0        |
| infra/monitoring                     | 0   | 0         | ok          | Y    | Y   | -   | -     | -    | Y   | Y   | Y   | Y    | s       | -      | s      | s     | s     | s      | 0        |
| infra/platform/observability/dev     | 38  | 3         | ok          | Y    | Y   | -   | -     | -    | Y   | Y   | Y   | Y    | s       | -      | s      | G     | -     | s      | 1        |
| infra/platform/observability/phoenix | 15  | 1         | ok          | Y    | Y   | -   | -     | -    | Y   | Y   | Y   | Y    | s       | s      | s      | s     | s     | -      | 0        |
| ai/agents                            | 82  | 9         | ok          | Y    | Y   | Y   | Y     | -    | Y   | Y   | -   | Y    | G       | s      | s      | s     | s     | s      | 1        |
| ai/images                            | 27  | 10        | moved       | Y    | Y   | Y   | Y     | -    | Y   | Y   | -   | Y    | G       | G      | s      | G     | G     | s      | 0        |
| ai/model-execution                   | 57  | 25        | moved+extra | Y    | Y   | Y   | Y     | Y    | Y   | -   | Y   | Y    | G       | s      | s      | s     | s     | G      | 0        |
| ai/models                            | 40  | 6         | ok          | Y    | Y   | Y   | Y     | -    | Y   | Y   | Y   | Y    | G       | -      | s      | s     | s     | s      | 0        |
| commerce/billing                     | 35  | 10        | ok          | Y    | Y   | Y   | Y     | Y    | Y   | Y   | -   | Y    | G       | G      | s      | -     | s     | s      | 0        |
| commerce/entitlements                | 16  | 1         | ok          | Y    | Y   | Y   | Y     | Y    | Y   | Y   | -   | Y    | G       | -      | s      | -     | G     | s      | 0        |
| commerce/pricing                     | 4   | 0         | ok          | Y    | Y   | Y   | Y     | -    | -   | -   | -   | Y    | s       | s      | s      | -     | -     | -      | 0        |
| commerce/usage                       | 67  | 27        | ok          | Y    | Y   | Y   | Y     | Y    | Y   | Y   | -   | Y    | G       | s      | s      | -     | G     | s      | 0        |
| domain/admin                         | 32  | 14        | ok          | Y    | Y   | Y   | Y     | -    | Y   | Y   | Y   | Y    | G       | -      | s      | -     | s     | s      | 0        |
| domain/content-packages              | 19  | 3         | ok          | Y    | Y   | Y   | Y     | -    | Y   | Y   | -   | Y    | G       | s      | s      | -     | s     | s      | 0        |
| domain/stories                       | 49  | 10        | ok          | Y    | Y   | Y   | Y     | -    | Y   | Y   | -   | Y    | G       | G      | s      | -     | s     | G      | 0        |
| domain/story-play                    | 149 | 44        | ok          | Y    | Y   | Y   | Y     | Y    | Y   | Y   | Y   | Y    | G       | -      | s      | G     | s     | G      | 2        |
| domain/storyteller                   | 45  | 10        | ok          | Y    | Y   | Y   | Y     | -    | Y   | Y   | -   | Y    | G       | s      | s      | -     | s     | s      | 0        |
| foundation/cache                     | 24  | 1         | ok          | Y    | Y   | Y   | Y     | -    | Y   | Y   | -   | Y    | G       | s      | s      | s     | s     | s      | 0        |
| foundation/config                    | 24  | 8         | ok          | Y    | Y   | -   | -     | -    | -   | -   | -   | Y    | G       | G      | s      | -     | s     | s      | 0        |
| foundation/db                        | 59  | 2         | ok          | Y    | Y   | Y   | Y     | Y    | Y   | Y   | -   | Y    | G       | G      | s      | s     | -     | s      | 1        |
| foundation/object-storage            | 33  | 0         | ok          | Y    | Y   | Y   | Y     | -    | Y   | Y   | -   | Y    | G       | s      | G      | -     | -     | s      | 0        |
| foundation/observability             | 40  | 1         | ok          | Y    | Y   | Y   | Y     | -    | Y   | Y   | Y   | Y    | G       | G      | s      | G     | -     | s      | 6        |
| foundation/temporal-payloads         | 24  | 1         | moved       | Y    | Y   | Y   | Y     | Y    | Y   | Y   | -   | Y    | G       | G      | s      | s     | s     | s      | 0        |
| foundation/text-versioning           | 45  | 4         | ok          | Y    | Y   | Y   | Y     | Y    | Y   | Y   | Y   | Y    | G       | s      | s      | -     | s     | s      | 0        |
| platform/authn                       | 59  | 0         | ok          | Y    | Y   | Y   | Y     | Y    | Y   | Y   | Y   | Y    | G       | G      | s      | s     | G     | s      | 0        |
| platform/document-collections        | 103 | 9         | ok          | Y    | Y   | Y   | Y     | Y    | Y   | Y   | Y   | Y    | G       | s      | s      | -     | G     | s      | 0        |
| web/admin                            | 36  | 9         | ok          | Y    | Y   | -   | Y     | -    | Y   | -   | -   | Y    | s       | -      | s      | -     | G     | s      | 1        |
| web/authn                            | 28  | 5         | ok          | Y    | Y   | -   | Y     | -    | Y   | -   | -   | Y    | s       | -      | s      | -     | s     | s      | 1        |
| web/billing                          | 6   | 5         | ok          | Y    | Y   | -   | Y     | -    | -   | -   | -   | -    | s       | -      | s      | -     | -     | s      | 0        |
| web/design-system                    | 56  | 10        | ok          | Y    | Y   | -   | Y     | -    | Y   | -   | -   | Y    | s       | -      | s      | s     | G     | s      | 1        |
| web/document-viewer                  | 15  | 0         | ok          | Y    | Y   | -   | Y     | -    | Y   | -   | -   | Y    | s       | -      | -      | -     | G     | s      | 0        |
| web/http                             | 31  | 3         | moved       | Y    | Y   | -   | Y     | -    | Y   | Y   | -   | Y    | s       | s      | s      | s     | s     | s      | 1        |
| web/library                          | 24  | 2         | ok          | Y    | Y   | -   | Y     | -    | Y   | -   | -   | Y    | G       | -      | s      | -     | G     | s      | 0        |
| web/stories                          | 51  | 14        | ok          | Y    | Y   | -   | Y     | -    | Y   | Y   | -   | Y    | G       | s      | s      | -     | G     | s      | 3        |
| web/story-play                       | 47  | 7         | ok          | Y    | Y   | -   | Y     | -    | Y   | Y   | -   | Y    | G       | -      | s      | -     | G     | s      | 1        |
| web/story-workbench                  | 29  | 4         | ok          | Y    | Y   | -   | Y     | -    | Y   | Y   | -   | Y    | G       | -      | s      | -     | G     | s      | 0        |
| tools/storyteller-publish            | 11  | 0         | ok          | Y    | Y   | Y   | Y     | -    | Y   | Y   | -   | Y    | s       | s      | s      | -     | -     | s      | 0        |
| work                                 | 15  | 1         | ok          | Y    | Y   | -   | -     | -    | Y   | -   | -   | Y    | -       | -      | s      | G     | -     | s      | 0        |

Not applicable, honestly: `Owned data` where a unit stores nothing; Services for web packages and `apps/web` (the [service rule](../../../../.agents/rules/service-structure.md) is server side); `Errors` and `Configuration` for most infrastructure units. Today none of these says so.

Best passages to copy:

- `packages/foundation/cache/REQUIREMENTS.md:13-24` (CA-1 to CA-9): one behaviour each, trigger first, failure stated, error without the value.
- `packages/commerce/usage/REQUIREMENTS.md:233` (USG-49): labelled Objective with target, workload and method.
- `packages/foundation/object-storage/REQUIREMENTS.md:28` (OBJ-10 and neighbours): "When X, call does Y and returns Z".
- `packages/foundation/db/REQUIREMENTS.md:65` (DB-48): refusal, what it names, and the one exception.
- `packages/commerce/pricing/REQUIREMENTS.md` "Services": `None:` with the reason.

Worst divergences: SP-96 and STL-7 (a page in one ID); `design-system` 3,042-character line; `apps/worker` own headings; `monitoring` without IDs; three owners of tables without `Owned data`; `agents` answering telemetry as an exclusion.

## Graded sample

64 statements, seed 7: 40 pass, 24 fail. Faults: **S** more than one obligation, **V** not verifiable, **U** ambiguous or a fragment, **I** implementation or history. Quotes are openings; rewrites keep the meaning of the visible text and must be checked against the whole statement before use.

- `apps/api:131` API-69 (S) "In development, when a request starts a durable execution…" → "In development, a durable execution started by a request carries that request's `traceparent` and no other trace field." / "Only while the API records the request's span." / "Starting it creates no span."
- `apps/api:137` API-55 (S) → "Readiness is served outside `/api`." / "It reports not ready while the database check fails, and ready once it passes." / "No other dependency affects it."
- `apps/api:143` API-58 (S) → "After the listener stops, admitted requests finish." / "New authentication work then answers `503`." / "Database pools close after the drain." / "Telemetry is flushed last."
- `apps/web:13` WEB-1 (S) → "Every route renders a screen of its owning web package." / "A route file holds only parameters, rendering policy, metadata, session check, initial read and composition."
- `rabbitmq:11` MQ-1 (U, V: no verb) "The RabbitMQ Cluster Operator at a pinned version and one broker cluster…" → "The unit installs the RabbitMQ Cluster Operator at a pinned version." / "It declares one broker cluster with persistent storage whose replica count is a value."
- `agents:116` AGT-79 (S, I) → "The composition entry exports `Workspace`, its filesystem error classes and types from the module instance its workspace tools use." The ban on importing `@mastra/core` belongs to lint; delete "(for SP-70)".
- `images:94` PIX-24 (S, wrong unit) → "A `succeeded` outcome carries the provider's image URL unchanged." The caller's duties go to the calling unit's set.
- `model-execution:152` MEX-30 (S) → "Activities receive the consumer's hooks at composition." / "If any hook, the generator or the storage is missing, composition fails." / "One composition serves one consumer." / "A job records only the consumer's key and subject id."
- `billing:38` BIL-14 (S) → "`processEvent` claims a stored, unprocessed event unclaimed for one minute." / "Any other event is left unchanged." / "It re-reads the object from Stripe and applies BIL-16 to BIL-20." / "If Stripe no longer has the object, the outcome is `gone`." / "On any other failure it releases the claim and records the error code or name, never the message." / "After ten attempts the outcome is `failed`."
- `usage:43` USG-15, `usage:50` USG-19 (S) → split the refusal from the closure rule; move "The caller sends only after commit" to the caller's set.
- `usage:233` USG-49 (S) → a Limit on rows read and written, and a separate Objective for latency.
- `admin:14` AD-5 (U, fragment) → "The package grants exactly these actions: …" / "`account.allowance.set` also covers freeze and unfreeze." / "A grant of one action grants no other."
- `admin:25` AD-16 (U, by analogy) → name each check instead of "those of the allowance change": make them one statement that both cite.
- `admin:120` AD-32 (S, V) → one statement per login, one per refused right; the rights list becomes a table cited by ID.
- `story-play:140` SP-212 (S) → "An admitted request opens one Usage operation in the transaction that writes the illustration and its job." / "It names one allocation, one attempt and a deadline." / "The workflow starts after commit; a failed start refuses nothing."
- `story-play:458` SP-194 (U) "Limit: a passage is at most 100,000 UTF-16 code units. **Policy.**" → one strength word per statement.
- `storyteller:14` STL-11 (S) → replace; refuse a stale expectation; unchanged content appends nothing; otherwise one revision.
- `storyteller:32` STL-7 (S, V) → one statement per thing the instructions say (about 10).
- `storyteller:52` STL-28 (S) → effect on the flag; repetition; uncertain outcome.
- `storyteller:172` STL-42 (V) "A copy depends on nothing about its source after it commits." → "Changing, archiving or removing a source leaves every copy of it unchanged and readable."
- `cache:40` CA-24 (S, I) → "resolves after the server confirms"; "delivers each message with its channel"; "follows CA-12 to CA-15 and CA-18"; delete "for SP-180".
- `config:47` CFG-17 (S) → override content; delete a file; list the functions that see the edit; edits end with the test.
- `design-system:70` DS-47 (S) → heading; description; actions and wrapping; `null` and `false`.
- `story-workbench:26` SWB-8 (U) "silence policy" → name the bound that defines it.

## The template

Section order keeps today's order and adds three headings, so most sets move nothing. All `##` headings and the three `###` headings under Interface are always present. An empty one holds exactly one line, `None: <reason>.`

```markdown
# @offscreen/<name> requirements

ID prefix: `XX`.
Kind: <server package | domain package | web package | app | tool | infrastructure unit | tree>.
Owns: <one sentence>.
Does not own: <thing> ([owner](link)); <thing> ([owner](link)).

## Purpose

<At most five lines: the question this unit answers, with the product or system link.>
Consumers: <units, or None: reason>.

## Interface

### Offers

<What a consumer can call: exports by entry, commands, or "the routes in openapi.json".>

| Name | Kind | Statements |
| ---- | ---- | ---------- |

### Errors

<Every error or refusal code a consumer can receive. Status codes stay with their owner.>

| Code | Means | What changed | Statements |
| ---- | ----- | ------------ | ---------- |

### Configuration

<Every setting this unit reads. Defaults and ranges are in Bounds.>

| Setting | Required | Validated by | Statements |
| ------- | -------- | ------------ | ---------- |

## Required behavior

### <Capability>

- **XX-1** When <trigger>, <subject> <does what> and <what the caller receives>.
- **XX-2** If <failure>, <subject> <response>, and <what did not change>.

## Services

| Service | Responsible for | Statements | May call | Not its job |
| ------- | --------------- | ---------- | -------- | ----------- |

## Files

| Folder | Holds | May import from |
| ------ | ----- | --------------- |

| File | Its job | Must not hold |
| ---- | ------- | ------------- |

## Owned data

<One row per table, bucket, key family or queue.>

| Data | Kept until | Erased by | Statements |
| ---- | ---------- | --------- | ---------- |

## Invariants

- **XX-10** <What is always true, or never happens.>

## Bounds

- **XX-20** **Limit:** <value, unit, what happens beyond it>.
- **XX-21** **Objective:** <target, workload, percentile> (method).

| Bound | Value (policy) |
| ----- | -------------- |

## Best effort

- **XX-30** <What may be lost, and how the loss shows.>

## Concerns

| Concern                | Answer                       |
| ---------------------- | ---------------------------- |
| Authorization          | XX-2, XX-10                  |
| Untrusted input        | XX-4                         |
| Concurrent calls       | XX-11                        |
| Repetition and retry   | None: every call only reads. |
| A dependency fails     | XX-2                         |
| Atomicity              | None: nothing is written.    |
| Retention and erasure  | None: nothing is stored.     |
| Telemetry              | None: the caller records it. |
| Paid or external calls | None: makes none.            |

## Not required

- <Exclusion or other owner's duty, with link.>

## Open questions

- **Needs clarification:** <question>. Owner: <who>. Blocks: <IDs or work>.
```

Statement rules inside it: one obligation; at most 60 words; one sentence per line; no date, approval, migration number, commit link, work item or test note; strength is one of nothing, **Limit** or **Objective**; a proof note only as `(inspection)`, `(analysis)`, `(demonstration)` or `(not built)`.

By kind (only these differences):

| Kind                         | Difference                                                                                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Server and domain package    | All sections.                                                                                                                                    |
| Web package, `apps/web`      | `Services` says `None: web packages have no services.` Offers lists screens and hooks. Errors lists what the person sees.                        |
| App                          | Offers points at the generated specification or command list; no copy of routes.                                                                 |
| Tool                         | Offers lists commands; Errors lists exit codes.                                                                                                  |
| Infrastructure               | Offers lists endpoints and values; `Services` is `None:`; `Files` is optional until the check covers it; `Owned data` lists volumes and backups. |
| `docs/`, `work/`, `.agents/` | Same headings; Interface, Services and Files answer `None:`.                                                                                     |

Why each addition earns its place:

| Addition                | Defect it would have shown                                                            |
| ----------------------- | ------------------------------------------------------------------------------------- |
| Always-present headings | Three table owners without `Owned data`.                                              |
| Offers                  | DS-42 in one line; SP-150 without names; surface under two different headings.        |
| Errors                  | SP-39's closed set listed nowhere in the set.                                         |
| Configuration           | `REDIS_URL` checked two ways (`cache/README.md:53`).                                  |
| Concerns                | Telemetry answered as an exclusion, or not at all; no way to see an unasked question. |
| Open questions          | `Needs clarification` blocks scattered through 15 sets.                               |
| 60 words, one per line  | SP-96, STL-7.                                                                         |

Rejected: a `Security` section and a `Telemetry` section (the Concerns row plus a capability group does it); `Dependencies` (Services, Files and `package.json` own it); rationale, priority, author, version fields; scenarios.

## Trial: Pricing rewritten

```markdown
# @offscreen/pricing requirements

ID prefix: `PRC`.
Kind: domain package.
Owns: the commercial offers an account can buy and their binding to the payment service's prices.
Does not own: payment and the subscription lifecycle ([Billing](../billing/REQUIREMENTS.md)); features ([Entitlements](../entitlements/CONTRACT.md)); spending ([Usage](../usage/REQUIREMENTS.md)).

## Purpose

Pricing answers "what can be bought, and which Stripe Price is it here?" for [membership and payments](../../../docs/product/policies/membership-and-payments.md#the-offer).
Consumers: Billing.

## Interface

### Offers

| Name                  | Kind     | Statements   |
| --------------------- | -------- | ------------ |
| `MEMBERSHIP_OFFER_ID` | constant | PRC-1, PRC-4 |
| `readMembershipOffer` | function | PRC-2, PRC-4 |

### Errors

| Code                                                     | Means                    | What changed | Statements |
| -------------------------------------------------------- | ------------------------ | ------------ | ---------- |
| `Error` naming `STRIPE_MEMBERSHIP_PRICE_ID`, not a value | The setting is malformed | Nothing      | PRC-3      |

### Configuration

| Setting                      | Required | Validated by          | Statements   |
| ---------------------------- | -------- | --------------------- | ------------ |
| `STRIPE_MEMBERSHIP_PRICE_ID` | No       | `readMembershipOffer` | PRC-2, PRC-3 |

## Required behavior

### The offer

- **PRC-1** The catalogue holds one offer, `membership-monthly`: a subscription billed monthly, quantity one.
- **PRC-2** `readMembershipOffer(env)` returns the offer bound to the Price ID in `STRIPE_MEMBERSHIP_PRICE_ID`.
  When the setting is absent or empty, it returns `null`.
- **PRC-3** When the Price ID is not `price_` followed by 1 to 250 letters, digits or underscores, the call throws.
  The error names the setting and never its value.
- **PRC-4** `@offscreen/pricing` exports at runtime exactly `MEMBERSHIP_OFFER_ID` and `readMembershipOffer`.

## Services

None: Pricing is one pure calculation without I/O.

## Files

| Folder | Holds         | May import from |
| ------ | ------------- | --------------- |
| `./`   | The one offer | every folder    |

| File             | Its job                                                         | Must not hold                       |
| ---------------- | --------------------------------------------------------------- | ----------------------------------- |
| `index.ts`       | The root entry: the named exports of PRC-4.                     | Decisions (`offer.rules.ts`)        |
| `offer.rules.ts` | The one offer and its binding to the Stripe Price (PRC-1 to 3). | Stripe calls (`@offscreen/billing`) |

## Owned data

None: the amount and currency live on the Stripe Price.

## Invariants

None: the statements above are each call's whole behavior.

## Bounds

None: the only limit is the Price ID form in PRC-3.

## Best effort

None: nothing may be lost.

## Concerns

| Concern                | Answer                              |
| ---------------------- | ----------------------------------- |
| Authorization          | None: the offer is public.          |
| Untrusted input        | PRC-3                               |
| Concurrent calls       | None: a pure calculation.           |
| Repetition and retry   | None: a pure calculation.           |
| A dependency fails     | None: it has none at run time.      |
| Atomicity              | None: nothing is written.           |
| Retention and erasure  | None: nothing is stored.            |
| Telemetry              | None: Billing records what it does. |
| Paid or external calls | None: payment is Billing's.         |

## Not required

- Plan versions, tiers, tariffs, credit offers, currencies and amounts held in Storyhand ([membership and payments](../../../docs/product/policies/membership-and-payments.md#not-required)).

## Open questions

None: nothing is open.
```

JUDGMENT from the trial: it grows from 36 to about 110 lines, mostly empty answers. For tiny units that is the price of sameness. Trim option: one `None: <reason>.` line may replace `Invariants`, `Bounds` and `Best effort` bodies, but the headings stay.

## What a check can enforce

Extend `scripts/repo-tools/check-trace*` (it already parses sets and has `sectionRows`). Block new findings with `--target` first, then block all.

| Check                                                                       | How                                                       |
| --------------------------------------------------------------------------- | --------------------------------------------------------- |
| Title, the four opening lines, prefix, kind                                 | Regular expressions.                                      |
| All headings present, in order, no others                                   | Compare the `##` list; `###` under Interface fixed.       |
| Empty section is `None: …`                                                  | Body is one such line, or has a list or table.            |
| Concerns table has exactly the rows, each IDs or `None:`                    | `sectionRows`; IDs must exist.                            |
| Offers names equal the export map's runtime names                           | Compare with `exports`; public tests already do per unit. |
| Settings named equal those read                                             | Search `src` for env names.                               |
| Tables in `src` imply `Owned data` rows                                     | Find `pgTable(`.                                          |
| Statement at most 60 words; cell at most 200 characters                     | Count.                                                    |
| No date, "approved", "ratified", `/blob/<sha>`, "(for XX-n)", "(unverified" | Banned patterns.                                          |
| Proof or method present; `(not built)` matches expected-failure             | Make rules 1, 3, 4, 7 blocking.                           |
| Error codes in Errors exist in source                                       | Later; needs one `*.errors.ts` convention.                |

Review only: one obligation, ambiguity, truthfulness of a `None:` reason, right owner, no implementation. Vague-word detectors are about 59% precise ([Femmer et al.](https://arxiv.org/abs/1611.08847)): use as review hints, never blocking. No new tool is needed: [markdownlint MD043](https://github.com/DavidAnson/markdownlint) can require headings and [Vale](https://docs.vale.sh/topics/styles) can ban words, but our parser does both and resolves IDs. `remark-validate-links` already checks links.

## Proposed rule text

For [documentation](../../../../.agents/rules/documentation.md#requirement-sets), which the precision rule's index names.

1. A unit states its requirements in `REQUIREMENTS.md` at its root, nowhere else.
2. A set begins with its title and the lines `ID prefix`, `Kind`, `Owns`, `Does not own`.
3. A set has these headings in this order, all of them, and no other: Purpose, Interface, Required behavior, Services, Files, Owned data, Invariants, Bounds, Best effort, Concerns, Not required, Open questions.
4. An empty section holds one line: `None: <reason>.`
5. Every concern row holds statement IDs or `None: <reason>.`
6. A statement states one obligation in at most 60 words.
7. A statement's sentences start on separate lines.
8. A table cell holds at most 200 characters; longer content is a statement the cell cites.
9. A set holds no date, approval, work item, migration number, commit link or test note.
10. A statement that another unit must meet is written in that unit's set, not this one.
11. Every statement has a specification test or one method note.
12. A change to what a unit offers, refuses or reads from its environment changes Interface first.

For package READMEs:

13. A package README has: a title, the requirements link, a short introduction, then `## Using it`, `## Development`, `## Known gaps`, in that order, and nothing else.
14. A README lists no files and states no requirement.

For rules:

15. Each rule has one owning file; other files link to it and do not restate it.
16. A rule a tool enforces is one sentence naming the tool.
17. `AGENTS.md` is at most 200 lines and 2,500 words.

Also delete "No frontmatter, inline IDs, registry, parser" (`documentation.md:75`), "leave out any that would be empty", and the `## Requirements` in README option. Rename the three `CONTRACT.md` to `REQUIREMENTS.md` (links change; `git mv`). Add `Services` and `Files` to the list in the documentation test, or derive both from one constant.

## Size of the conversion

Every set needs the opening lines, three new headings, `None:` answers and line breaks: all mechanical. The real work is splitting long statements, filling Interface and Concerns from source, and the questions that filling them will raise.

| Group                                                                                                                  | Sets | Statements over 60 words | Judgment                                                                          |
| ---------------------------------------------------------------------------------------------------------------------- | ---- | ------------------------ | --------------------------------------------------------------------------------- |
| `story-play`                                                                                                           | 1    | 44                       | Large; split by capability, several builders.                                     |
| `usage`, `model-execution`                                                                                             | 2    | 27, 25                   | Large.                                                                            |
| `admin`, `stories`, `storyteller`                                                                                      | 3    | 14, 10, 10               | Medium; also new `Owned data`.                                                    |
| `images`, `billing`, `web/stories`, `web/design-system`                                                                | 4    | 10, 10, 14, 10           | Medium.                                                                           |
| `document-collections`, `agents`, `web/admin`, `infra/development`, `config`, `api`, `web`, `web/story-play`, `models` | 9    | 6 to 9 each              | Medium.                                                                           |
| Other package, app and tool sets                                                                                       | 17   | 0 to 5 each              | Small.                                                                            |
| Infrastructure, `docs`, `work`, `.agents`                                                                              | 19   | 0 to 3 each              | Small; `monitoring` needs IDs and tests traced; `host` needs writing or deleting. |

Totals: 55 sets, 1,911 statements, 291 to split (perhaps 700 to 900 statements result), 28 without proof, 26 mismatched `(not built)` marks, 42 package, app and tool READMEs, 3 renames.

Order: (1) rule text and template; (2) checks, blocking new findings only; (3) Pricing and Cache as the two models; (4) units by size, smallest first; (5) checks block everything.

Splitting a statement mints new IDs and retags tests. Keep the old ID on the main obligation, give new numbers to the rest (the rules forbid renumbering). A split that changes no behavior is maintenance; a gap that filling Concerns reveals is a requirements change and goes to the owner.

## Needs the owner

- Heading rule: always present with `None:` (recommended) against today's "leave empty ones out".
- Cost: this is weeks of agent work across 55 sets. Recommended: do it with the backend code of each unit, not as one documentation campaign.
- Renaming `CONTRACT.md`.

## Not verified

- Sets were read with long lines cut to about 200 characters, except `cache` and `pricing` and the statements quoted for review. A rewrite above may miss a clause.
- The audit columns are keyword matches. The grading is one reader's judgment on 64 statements.
- READMEs: headings for all, full text for `cache` and `pricing`, parts of others.
- INCOSE's guide (HTTP 403) and ISO/IEC/IEEE 29148 (paywalled) were not read; claims rest on contents pages and our skill's summary. DO-178C is from an encyclopedia. Google's developer style guide was read for tables only; Microsoft's not at all.
- That sentence-per-line survives our Prettier run was not tried.
- `.agents/test` and `work/test` were not studied in detail.
