# DOC-D01 | Versioned text storage renewal

**Standing:** owner-selected Design investigation, 2026-12-04; not ratified, Ready or commissioned. **Existing workspace:** `packages/foundation/document-versioning` (`@offscreen/document-versioning`). **Kind:** renewal. Selection baseline `8925815edbfb8399cd13e1d502f4c35eee1d60d9`; re-read current main before design work.

**Current proposed target:** [E1 draft](E1-DRAFT.md) (original source review `main=f2cb74638afd9e74da67c32d34fd752f6d958a3c`; DOC/OBJ seam reconciled against `ff0926bfe4facec90ec7a81f37f07a0ce3cbad18`; independent review and compatibility custody pending; not ratified).

## Owner intent

A reusable mechanism that stores immutable, forkable revisions of text in object storage and reconstructs any exact revision as a complete text file. Markdown is a primary use case, not an intrinsic format restriction: investigate arbitrary UTF-8 text (Markdown, JSON, YAML, code and plain text). Preserve the Git-inspired idea, not a requirement to implement a Git server or the Git wire/storage format. Package name, API and physical representation are open design decisions.

Logical history should be independent of physical storage: store a full text snapshot when appropriate, use compact deltas for nearby edits when beneficial, and periodically choose another full snapshot to bound read/reconstruction cost. When a delta is nearly as large as a snapshot or not worth its cost, use a full representation. Forks must preserve exact historical content and parent identity, not require copying all prior bytes.

## Scope and decisions

- Read the current implementation, CONTRACT, tests, historical evidence and actual consumers. The existing E1 already has compressed snapshots, adaptive single-hop COPY/ADD anchor deltas, immutable hashed logical records and bounded reconstruction; measure its useful behavior rather than assume it should survive unchanged.
- Compare established libraries/algorithms and conventional storage patterns against the requirements. Evaluate compressed full snapshots as a baseline, delta encodings, chain versus anchor choices, bounded reconstruction, actual serialized/compressed size, write/read amplification and plausible edit/fork workloads. Choose a simple justified algorithm and format; no arbitrary threshold is preselected.
- Decide logical revision identity, parent/fork semantics, exact byte/text round-trip (including Unicode and line endings), no-op semantics, content/format limits, corruption/missing behavior, concurrent creation/idempotency and immutability. Do not silently normalize text or publish an unverifiable revision. Determine how old stored revisions remain readable or are migrated safely if the format changes.
- Work with OBJ-D01 on the minimum physical storage contract. Keep filenames, paths, collection membership, branch/head publication, access permissions and business ownership with future domain/application packages, unless a concrete generic primitive is independently justified. No speculative CRDT, merge UI, Git server, repository hosting or GC engine.
- Compare the current name and package boundary with simpler names such as `text-versioning`; make a deliberate recommendation based on actual responsibility. No rename or source change is commissioned yet.
- Provide representative worked revisions (small edit, full rewrite, fork, missing/corrupt base), compact target tree, API/algorithm decisions, compatibility disposition and proportionate evidence plan. Optimize only against plausible workloads; preserve correctness before compression savings.

## Existing inputs

- [Document versioning](../../../../packages/foundation/document-versioning/README.md), [contract](../../../../packages/foundation/document-versioning/CONTRACT.md), source and tests. Historical source acceptance at `c9216b2cd91ca466f033334b61a69f89b960ec99` is prior evidence, not proof of a new target.
- [Object storage counterpart](../object-storage/README.md); inspect surviving consumer source and product intent for Library/Workbench/Storyteller without redesigning those domain packages.

## Working method and authority

Dedicated ChatGPT design owner, to be assigned by the repository owner. Start from the latest published `main`, `AGENTS.md`, `CHATGPT.md`, applicable architecture, design and review rules, and the actual source/test/consumer graph. Establish the ordinary professional solution using current upstream SDK/library documentation and examples before judging inherited machinery. Preserve useful ideas and required guarantees, not necessarily source, names, packages or old proof frameworks. Prefer small native composition and a readable target tree. Resolve consequential choices in this Design before implementation planning; use proportionate review and evidence. Record exact reviewed SHA and any source drift from the previous foundation batch. Coordinate real seams with counterpart owners, not speculative interfaces.

This assignment is investigation and dossier authoring only. No runtime edits, implementation commission, live resource operation, migration, deletion, paid provider call or production exposure. Do not edit the previous batch's active source or shared implementation files. Preserve actual existing obligations and distinguish design selection from construction and qualification. The next milestone is a compact target proposal, ownership/source map, justified choices and proportionate acceptance boundary for owner ratification.
