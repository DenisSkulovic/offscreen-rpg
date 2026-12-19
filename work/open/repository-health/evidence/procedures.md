# Process audit: offscreen-rpg @ main e6c836bb8 (read-only, 2026-12-19)

Method: grep/read only. Counts are from the working tree. "Confirmed" = I read the lines; "Suspected" = inferred.

## Measurements

- Always loaded: AGENTS.md 156 lines, 3,080 words, 26.8 KB (about 7k tokens). It meets the 200-line limit (AH-33) with dense lines (3 lines over 600 chars). CLAUDE.md 9 lines.
- Procedure corpus words: root docs 13.1k (AGENTS, CLAUDE, CHATGPT, WORKFLOW, REPOSITORY-STRUCTURE, ENGINEERING); .agents/rules 42.0k (17 files); references 6.6k; knowledge 34.4k (14 guides); skills 12.6k (21 skills); adapters .claude + .cursor 3.7k. Total about 112k words.
- Governed docs: product 20.9k, system 9.9k, architecture 7.8k, decisions 12.2k, guides+runbooks 7.8k, 47 unit requirement sets about 64k.
- Task bundles ("Writing code"): AGENTS + code-quality (3.7k) + verification (3.9k) + one stack file (2-3k) + architecture-boundaries (3.6k) is about 17k words. A requirements change adds WORKFLOW (4k), design (4.3k), documentation (3.6k), the component-requirements skill (2.6k) and the issue-workflow skill: roughly 30k words.
- work/open: 92 .md files, 165k words (more than the whole procedure corpus). work/archive: 643 tracked files, about 1.1M words, 156 item folders (131 under `other/`).

## HIGH

### H1. No rule makes CI or "green" a gate, and the verification rule permits red (confirmed)

- verification.md:129-138 says full lint/type/test/build run "at a verification point, not after each construction edit" and "No full lint, type, build or test on every save".
- verification.md:100 says "A red test is not automatically a blocker". The checkpoint definition (lines 91-98) requires only "a passing structure gate and the other indispensable checks".
- git-lifecycle.md:61 says CI is "Detection only" and that main has no protection.
- `grep -rin "gh run|ci status|check run"` over AGENTS, WORKFLOW, rules, references and skills returns nothing. No document tells an agent to read CI, and Definition of Done (WORKFLOW:177) says "The structure gate passed", not "CI is green on main".
- Consequence: this is the systemic cause of known items (a) and (f). The corpus lets main go red without anyone being responsible.
- Fix:
  - Define "green" once in verification.md: main CI (code, docs and structure workflows) passing at the merge SHA.
  - Make it a closure and merge step: the integrator runs `gh run list --branch main --limit 3` and records the result.
  - Add a stop rule: while main CI is red, only fixes for the red check merge.
  - Mechanical: a scheduled workflow that opens or labels an issue when main is red for more than a day, or a `pnpm check:green` that wraps `gh run list`.
  - Highest-leverage cheap step: owner-enabled branch protection or a merge queue (an owner decision, already named in git-lifecycle:61).

### H2. Retention contradiction plus no trigger: archive (confirmed)

- WORKFLOW.md:181, work/README.md:40 and archive/README say "Two days after closing it is deleted with a ledger entry (owner decision 2026-12-10)".
- REPOSITORY-STRUCTURE.md:74 says "Age prompts a review; it never authorizes deletion". Line 136 says "Never infer deletion authority from seven days elapsed", and lines 126-136 give a six-step gate that includes "owner permission for destructive cleanup".
- WORKFLOW:181 says REPOSITORY-STRUCTURE "owns retention", so the two conflict inside the owner. repository-maintenance.md:42 adds "review pruning every few working days".
- Three numbers (2 days, 7 days, "a few working days") and no actor, no date field and no check.
- Evidence of the result: 156 archive folders, all dated 2026-12-08 to 12-11 (22/87/26/21), none pruned since b67e3a50a (12-10). The archive/2026-12/README index lists 124 entries against 156 folders (hand-maintained, drifting).
- Fix:
  1. Pick one rule and delete the others. Recommend: closing an item writes its ledger row at archive time (SHA of the archive commit); a script deletes folders older than N days.
  2. Make the folder name carry the close date (it already does: `YYYY-MM-DD--slug`).
  3. Add `scripts/repo-tools/prune-archive.mjs --check`: list `work/archive/*/*/<date>--*` older than N days (N from one constant), exit 1 if any. Run it in check:structure as a warning that fails the build after N+3 days, and in the pre-push hook so the coding agent sees it.
  4. Generate the archive README index and the ledger row from the folder, so there is nothing to forget.

### H3. Issue-record template is not followed (confirmed)

- Of 198 ISSUE.md files (open + archive): "Specification impact" appears in 8, "## Closure" in 5, "## Footprint" in 10, "## Verification record" in 6, "Requirements built to" in 10, `**State:**` in 78, `**Type:**` in 41.
- The template (issue-record.md) dates from 2026-12-10, but 21 items archived on 12-11 still mostly lack it (only doc-req-01 and ds-tool-01 have Specification impact; none has Closure).
- documentation.md:83 says every material issue fills the table before Ready. Nothing checks it.
- Open records use free-form headers, e.g. spr-03 `**State:** planned` and spg-01 `State: CANCELLED`.
- Consequence: the "specification impact" gate, which is how the corpus claims to prove spec-first order, leaves no evidence in about 96% of records.
- Fix: add `docs:check`-style test over `work/open/**/ISSUE.md`: required fields `Type`, `State` (enum from WORKFLOW:151-159), `Requirements built to`, and `Specification impact` before state >= Ready; `Closure` before state = Done. Run on new or changed files only, so history is not rewritten. Otherwise delete the template sections nobody fills; do not keep a ritual.

### H4. State vocabulary is ungoverned, and the process model's own states are violated (confirmed)

- WORKFLOW defines 7 issue states and nothing for epics, design proposals or initiatives.
- The records use `State`, `Standing` and `Status` interchangeably (work/README says "Standing" in its Open table). The vocabulary is "ratified/ratification" (51/44 hits in work/open), "defended" (43), "candidate" (209), "joined" (47), "activated", "counterpart-accepted", "Done at source scope" and "Done (owner acceptance pending)". None is defined in the WORKFLOW glossary.
- ratified/defended/activated appear in .agents rules only as forbidden words (product-documentation.md:46, technical-documentation.md:49), so an agent cannot look up their meaning.
- Issue states outside the enum: ISSUE.md in strict-enforcement has "Done (joined 43d6276a4; owner acceptance pending)"; graf-d01-04 "SUPERSEDED"; spg-01 "CANCELLED" (the enum has "Cancelled"); `mono-16` "In progress (public surface done ...)" with prose.
- Template says state is an enum. AH-13 says "each vocabulary has one owner" and is "(inspection)" only.
- Fix: add a state table for design proposal and epic to WORKFLOW (e.g. Proposed, Baseline approved, Planned, In construction, Accepted, Closed); define "joined" or replace it with "merged". Allow one `**State:**` line with enum value only; put qualifiers on a separate `**Pending:**` line. Check the enum mechanically (see H3).

### H5. A "Done" issue contradicts itself across documents (confirmed)

- WORKFLOW:177 (Definition of Done): "The issue record is closed and archived."
- git-lifecycle.md:75: "archive the issue record before merging; after the merge verify archive-present and open-absent".
- work/README.md:40: "a Done issue stays inside its open epic until the epic closes".
- Reality: work/open holds Done issues (e.g. 9 under strict-enforcement and 8 under component-requirements by their State line).
- Consequence: the closure checklist cannot be verified, and "open" is a mixture of work and finished evidence (open/ has 165k words).
- Fix: keep work/README's rule (nested items stay in the parent), correct WORKFLOW:177 and git-lifecycle:75 to say "Done, record complete; archived with its parent".

## MEDIUM

### M1. Work catalog and QUEUE drift (extends known c; confirmed)

- work/README.md Open table lists 5 items; open/ has 9 top-level folders. Missing from the table: story-play-renewal (merged yesterday), entitlements, document-collections-conformance, domain-capabilities.
- SPR-01 to SPR-06 ISSUE.md say "planned" with no State line; SPR EPIC.md says "planned 2026-12-18" although merged at e6c836bb8.
- spg-01 (CANCELLED) and graf-d01-04 (SUPERSEDED) still sit under open/. graf-d01-04 still carries an 8,082-word VERIFICATION.md.
- work/open/domain-capabilities holds only an ignored `.log` under `walkthroughs/` (no record), and an archived folder of the same name exists.
- Rule git-lifecycle:66 requires the catalog to be updated "at admission, archive, or material disposition". No check.
- Fix: generate the Open table from the records' `State` fields (a 40-line script), or delete the table and link `open/` only. Add to check: every `open/<top-level>` folder has exactly one INITIATIVE/PROPOSAL/EPIC/ISSUE record, and no record has a terminal state (Cancelled, Superseded, Closed).

### M2. Ledger is not "one line per item" (confirmed)

- work/README.md:13 and REPOSITORY-STRUCTURE.md ledger row say "one line per closed item: disposition, full Git SHA and original path; compact, never a reprinted archive".
- 2026-12.md has 213 rows averaging about 960 characters (max 1,948), carrying prose notes. Only 53 rows contain a 40-hex SHA. The 2026-11 ledger header is a long note with no SHA column.
- Fix: make the ledger machine-written by the prune script: columns `date | id | disposition | SHA | path`; cap note length at 120 characters.

### M3. STATUS.md and session minutes are untriggered (confirmed)

- STATUS.md is the 2026-11-27 baseline (known d). git-lifecycle:67 says it changes "when demonstrated capabilities change"; nothing observes that.
- session-minutes.md requires "one logical log per local day with meaningful repository work". Last entry is 2026-12-11; 347 commits since then.
- ROADMAP/QUEUE are current (12-18).
- Fix: drop STATUS.md as a hand-written file (make it a pointer to the latest verification record) or add a freshness check (last-modified older than N days while main moved, as a warning). Decide whether session minutes are still wanted; if yes, make the Stop-hook write the entry; if no, delete the rule (it costs 891 words and is not followed).

### M4. Contradictory test-runner rule (extends known e; confirmed)

- code-quality.md:138 says "Vitest is the one test runner; node:test suites are migrated". Reality: 22 units run `node --test` (api, worker, agents, models, entitlements, usage, admin, content-packages, stories, storyteller, cache, config, db, object-storage, observability, temporal-payloads, text-versioning, authn, document-collections, api-integration, db-migrations, storyteller-publish); 10 use vitest (web only). story-play and tools/verification have no `test` script.
- No unit has a `coverage` script (root `coverage` uses c8 with no threshold, MONO-17).
- Correction (coordinator): the migration is already planned as MONO-08 in the [strict enforcement epic](../../strict-enforcement/EPIC.md). The rule states that approved target in the present tense, which reads as fact. The missing `test` scripts belong to MONO-06 (one task set per workspace).

### M5. Requirement-to-test trace is unverified (confirmed gap; numbers approximate)

- Tests name statement IDs by convention (code-quality.md:136) but nothing checks it. The structure gate has no ID handling (grep of check-structure.mjs finds none).
- My rough scan (grep -w of each `**XX-n**` in test files): e.g. story-play 116/124, apps/api 63/74, web/story-play 27/41, infra/kubernetes 16/28, infra/kind 5/10, web/stories 34/41, infra/platform/observability/dev 0/36 and phoenix 0/15 (the last two probably false negatives from test paths).
- Statements marked `(not built)` (e.g. document-collections 13, stories 5) are not excluded automatically.
- Fix: a `check:trace` script. For each REQUIREMENTS/CONTRACT file, parse the IDs; every statement without `(not built)` must appear in a test title under its unit; fail on unknown IDs in tests; report statements marked `(not built)` that tests already cite. It is small (one regex) and delivers the owner's "every test proves a requirement; every requirement is proven" invariant. Start as report-only, then ratchet.

### M6. Requirement-set location is inconsistent (confirmed)

- Three forms: REQUIREMENTS.md (the large majority), CONTRACT.md (models, entitlements, text-versioning), embedded in README (storyteller `STL`, content-packages `CPK`, db-migrations). tools/verification has no README or requirements. infra/host, infra/monitoring, tools/storyteller-publish and tools/api-integration have no IDs.
- REPOSITORY-STRUCTURE:59 and the component-requirements skill explicitly allow this ("keeps its name"). Any tool or agent scanning `REQUIREMENTS.md` misses 6 units (this audit's own scan did).
- Fix: rename CONTRACT.md to REQUIREMENTS.md and extract the embedded sets; one `git mv` each. Add the unit-has-a-set test that technical-documentation.md:66 (rule 6, "Coverage") already demands but nothing tests.
- Related (g): the older sets (admin has 3 IDs, stories 7) have IDs only on the public surface.

### M7. Architecture description is stale in checkable ways (confirmed)

- building-blocks.md:56 says "Six of them [web packages] have no README yet". All 9 web packages have a README. The sentence points at risks-and-debt, which does not list it.
- tools/verification (a real package, root script `verify`) is absent from building-blocks. packages/commerce/billing and pricing (README-only reservations) are not mentioned, though DOC-35 allows "labelled Target".
- DOC-27 and DOC-35 are "(inspection)" only, so nothing catches this.
- Fix: a 15-line test in docs/test: every directory with a package.json under apps/packages/tools is linked from building-blocks.md, and every link target in the element tables exists. Fix the "Six" sentence.
- Product pages (confirmed, rough): 12 of 36 product pages have no inbound link from any unit requirement set or system page (glossary, stakeholders and the 5 scenarios are legitimately unlinked; the rest are operator-service-health, content-safety, creative-behavior, knowledge-and-perspective, worlds-and-entities, story-context only from one). Some are Storyteller behavior with no requirement owner (STL set lives in a README). 4 of 10 system pages link no unit set; 0 of 10 carry statement IDs.
- Fix: add a docs test: every product requirement heading is linked from at least one system or component set, or marked `(not built)` / "no unit yet" in docs/product/README. Report-only first.
- ADRs: 0003 to 0014 are retrospective, accepted 12-11. risks-and-debt.md lists seven consequential choices with no record, although decision-records.md says to record before baseline approval. Fine as a known gap, but nothing links the rule to an owner or date.

### M8. Same fact, several owners (confirmed examples; AH-26 "one owning file")

- Quality-control file list: code-quality.md:118-123 restates what `CONTROL_FILES` in check-structure.mjs owns (violates AH-30 "no file inventories"). One edit to the gate then needs a prose edit. Replace with a link to the script.
- Structure-gate behavior is described in AGENTS.md item 7, code-quality.md, git-lifecycle.md (three paragraphs), verification.md and HARNESS. Keep the code-quality section as owner.
- Retention: see H2.
- Closure steps: WORKFLOW DoD, issue-workflow step 5, git-lifecycle "Closing an issue", verification "Issue closure" (4 lists, each slightly different; see H5).
- Terms "Change" vs "issue": WORKFLOW calls the unit an Issue; git-lifecycle uses `change/<id>-<slug>` branches; ENGINEERING.md:44 still links a "Change work-unit standard". Cosmetic but breeds mixed vocabulary.

### M9. Hooks are optional and weak (confirmed; extends h)

- No pre-commit; pre-push runs only the structure gate; commit-msg checks message format.
- `repo:hooks:install` is manual; package.json has no `prepare`. A fresh clone has no hooks. git-commits.md:78 documents it, but nothing runs it.
- Local verification is intentionally discouraged (verification.md:129-138). This conflicts with the owner's goal "hook runs lint/test/build affected-only".
- Fix: `"prepare": "git config core.hooksPath .githooks"`. Use `turbo run lint typecheck test --filter=...[origin/main]` in pre-push (turbo `--affected`), with a cache. Keep the structure gate. Add a docs check to the same hook when `*.md` changed. State in verification.md that pre-push affected checks are the "useful local point".

## LOW

- L1. repository-maintenance.md owns a periodic health assessment but is "owner-requested", "not a CI gate", and has no trigger; no assessments have been recorded since it was written (12-11). Fix: add a scheduled workflow (weekly) that runs `repo:footprint`, the prune check, the link check and the trace report and posts one issue; or delete the procedure (84 lines).
- L2. `.agents/knowledge` (34k words, 14 guides) is not loaded by default and its use is optional ("the relevant section"). Probably fine; verify that no binding rule is hidden there (AH-8 says guides are non-binding, "inspection").
- L3. Skills: 21 skills, 10 of them 17-20-line stubs. Each has a duplicate adapter under .claude/skills (AH-20 is tested). Maintenance cost without much content; merge stubs into one "review" skill or leave as links in AGENTS table.
- L4. Three parallel indexes (AGENTS routing table, .agents/README rows, skill descriptions) plus `.cursor` rules. AH-11 tests presence, not agreement.
- L5. Open-record bloat: 165k words in work/open; spg-01 SUBTASKS.md 5,959 words, grafana PROPOSAL 11.5k, WRITER-QUALITY-EVALUATION 14k. planning.md "scale signals" are not enforced (suspected: no limit exists in tooling).
- L6. `ENGINEERING.md`, `CHATGPT.md`, `.cursor/MODEL-POLICY.md` (1,385 words) and `.claude/MODEL-POLICY.md` (1,014) hold policy that AH-19 says adapters must not (inspection only).
- L7. Docs: product and system pages comply with their own rules where tested: every page I checked has the DOC-7 opening line, requirement-set headings, no ID-like tokens, and the five rg "search leads" show only legitimate hits (work/backlog pointers in "Not required"). I found no product-page violation.

## What is working (to avoid removing)

- The docs tree has a real specification test (docs/test/docs.test.mjs, DOC-1..61) and the harness has one (.agents/test, AH-1..35 plus agnix). Their structural rules are mechanical and mostly green; the failures are the 35 broken links already known.
- Structure gate with target-copy gate and pre-push is a good model; extend it instead of adding prose.

## Priority recommendation (mechanical over prose)

1. Define green and make CI-red-on-main block merges (H1).
2. One retention rule plus `prune-archive` check wired into check:structure and pre-push (H2).
3. A `check:work` test: records' State enum, template fields, catalog vs open/, terminal states (H3-H5, M1).
4. `check:trace` for requirement IDs vs test titles, and a unit-has-a-set / has-a-test-script check (M4-M6).
5. docs test: building-blocks lists every package; fix stale sentences (M7).
6. `prepare` hook install and affected-only pre-push (M9).
7. Delete or merge prose rules that nothing checks: session-minutes, STATUS, parts of repository-maintenance, restated control lists (M3, M8, L1).
