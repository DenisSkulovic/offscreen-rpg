---
name: component-requirements
description: 'Use when writing, refining or auditing the requirement set and specification tests of one unit (a package, an app, a tool or an infrastructure unit) from its product, system and consumer sources. Not for system requirements in docs/system or for product pages.'
---

# Component requirements

Use this skill to write or refine **one unit's** specification: its requirement set and the specification tests that prove it. A unit is a package, an app, a tool or an infrastructure unit. The rules that bind the result are owned elsewhere and apply unchanged:

- [Requirement sets](../../rules/documentation.md#requirement-sets): the headings, statement IDs, verification methods, owned data, the vocabulary (limit, objective, policy, best effort) and where requirements come from.
- [Tests are specification](../../rules/verification.md#tests-are-specification): specification tests versus implementation tests, and what a specification test asserts.
- [Technical documentation](../../rules/technical-documentation.md): the type boundaries (type 2 component requirements, type 3 interface specification, type 6 README) and the compliance audit.
- [Where requirements live](../../../REPOSITORY-STRUCTURE.md#where-requirements-live): placement.

This skill is the procedure and the writing practice; [its industry basis](references/industry-basis.md) lists the standards it follows. [assets/REQUIREMENTS.md](assets/REQUIREMENTS.md) is the template. [Text Versioning](../../../packages/foundation/text-versioning/CONTRACT.md) and [its unit tests](../../../packages/foundation/text-versioning/test/unit/codec.test.mjs) are the worked example: a small unit with a persisted format, policy values, a bound, best effort, exclusions, and tests titled with the IDs they prove.

## Authority: what you may write

The set describes the **target**: what a sound unit of this kind must provide, not what the current code happens to do. Existing code may be far from it. Writing the set and its tests does not change production code; bringing the code into conformance is separate work against the new baseline.

| A statement whose source is…                                                                                 | You may…                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| A product requirement, a system requirement, an accepted decision, an external standard or provider contract | Write it and link the source.                                                                                                  |
| What a real consumer relies on (it imports the export, parses the format, depends on the error)              | Write it and name the consumer's statement it serves (for example, `for SP-80`). A consumer-relied contract is a requirement.  |
| A necessary consequence of one of the above (a derived local requirement)                                    | Write it and link what it derives from.                                                                                        |
| **Only** the current code or tests                                                                           | **Do not promote it.** Write it with a `> **Needs clarification:**` note, or list it for the owner. Never delete the behavior. |
| What a conventional unit of this kind provides (industry practice for its kind), with no source here yet     | Propose it in the issue record with its reason. It enters the set only after the owner approves it.                            |
| A new capability, a narrower guarantee or a changed contract                                                 | The same: a requirements change, proposed in the issue record for the owner ([who decides](../../../AGENTS.md#who-decides)).   |

Every statement in the set must be traceable to the first three rows or to an owner approval. A statement you cannot trace is a question, not a requirement.

## Procedure

1. **Fix the boundary.** Name the unit, its kind (table below), its public surface (`package.json` `exports`, routes, CLI, chart values, persisted tables or formats), the data it owns, its real consumers and its test suites. Compute consumers from the import graph; do not trust a README's list. Choose its ID prefix: two to four capital letters, unique across the repository (search the first lines of the existing sets for `ID prefix`).
2. **Read the sources before the code.** In this order:
   - the product pages the unit realizes ([product specification](../../../docs/product/README.md));
   - every [system concern](../../../docs/system/README.md) that constrains it (search the concern pages for the unit's responsibilities, not its name);
   - its entry in the [building blocks view](../../../docs/architecture/building-blocks.md) and the [information view](../../../docs/architecture/information.md) for what it owns;
   - accepted decision records that name it;
   - the unit's existing `README.md`, `REQUIREMENTS.md` or `CONTRACT.md`, as **claims to check**, not as authority.
3. **Harvest.** Read the exports, the persisted schema, the tests and how each consumer uses the unit. List candidate statements, each with its source. Code and tests are evidence here: they show what exists and what consumers rely on. Then list what a conventional unit of this kind would also be expected to guarantee (failure behavior, bounds, data lifecycle, concurrency) and is missing; those are proposals for the owner.
4. **Classify** every harvested fact using the table in [classification](#classification). Most facts in an existing README are not requirements.
5. **Propose the services.** For a unit with server-side logic, write its [service list](../../rules/service-structure.md#the-service-list) from the statements, not from the classes that exist, and get the owner's approval. Assign every statement of required behavior to one service.
6. **Write** the set from the [template](assets/REQUIREMENTS.md), following [statement practice](#statement-practice). Group required behavior by capability. Open each group with its source when it is not the unit's own purpose ("Constrained by …"). Give each statement its ID and, when it is not verified by a test, its verification method. Approved proposals go in; unapproved ones stay in the issue record.
7. **Specify in tests.** Map every existing test to the IDs it proves:
   - a test that proves statements becomes a specification test: retitle it with the IDs, and rewrite it against the public contract when it asserts internals;
   - a test of a hard internal algorithm stays as an implementation test, without an ID;
   - a test with no statement is listed for the owner (a missing requirement) or deleted (noise), and the handoff says which.

   Specify the public surface too: list each `package.json` `exports` entry with the names it exposes, state them in the set, and add the public-surface test ([verification](../../rules/verification.md#tests-are-specification)); a name designed for a consumer that does not exist yet is a `(not built)` statement with a `todo` surface test, and it is not exported until built.

   Then write a specification test for every test-verified statement that has none. When the current code does not meet a statement, mark the statement `(not built)` and its test as an expected failure with the runner's native feature (`it.fails` in Vitest, the `todo` option in `node:test`) naming the statement; conformance work removes the mark. Run the unit's tests: everything else passes.

8. **Move, don't drop.** Content that is not a requirement goes to its home in the same change: source map and known gaps to the README, rationale to a code comment or decision record, operating steps to the README's operating section or a guide. Retire the old document only after every unique claim has a home.
9. **Link the set** from the README's first lines: `Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).` Rename nothing: an existing `CONTRACT.md` keeps its name.
10. **Self-audit** with the [checklist](#self-audit) and fix every failure.
11. **Hand off** a short list: proposals awaiting the owner, statements with a Needs clarification note, statements traced only to a consumer (for the owner to confirm), `(not built)` statements with their expected-failure tests, untraced tests and their disposition, content you moved and where, and behavior you found that no source requires.

One unit per change. Work from providers to consumers (foundation, platform, then domain, web, apps, tools), so that a consumer's set can link to its providers instead of restating them.

## Unit kinds: what the public contract is

| Kind                                                     | Its requirements state                                                                                                                                                                                                                                                 | They do not state                                                                                             |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **Library package** (foundation, platform, ai, commerce) | Its declared surface (the names each export-map entry exposes) and the semantics of each export: preconditions, result, failure (which error, and that nothing happened), concurrency and limits. Persisted formats it writes or reads; owned data when it has tables. | Function signatures (the types are the interface specification), internal modules.                            |
| **Domain package**                                       | Its commands and reads: who may call them, what they establish, what is refused, idempotency, events it emits. Its owned data: authority, identity, integrity, lifecycle, access paths and their load.                                                                 | Product behavior the user observes: link the product page that owns it.                                       |
| **Web package**                                          | Which product pages and states it realizes (link them), the state each screen must handle (loading, empty, refused, failed, stale), accessibility, what it may hold in the browser and for how long.                                                                   | Visual design, component trees, copy already owned by the product page.                                       |
| **App** (`web`, `api`, `worker`)                         | What it composes and exposes: the capabilities it hosts, its HTTP or task contract (linked to the interface specification), configuration it requires and refuses, start, readiness and shutdown behavior.                                                             | Product logic (it lives in packages), route lists, environment variable tables.                               |
| **Tool**                                                 | The command's contract: inputs, outputs, exit status, what it may change and the guards that refuse an unsafe target, idempotency and re-run behavior.                                                                                                                 | Flags and usage text (`--help` and the source are the reference).                                             |
| **Infrastructure unit**                                  | The service it provides to its consumers: guarantees, bounds, durability and recovery, what its operator can observe and control, which environments it serves.                                                                                                        | Chart values, resource names, versions, commands. They live in the source and the README's operating section. |

## Classification

| A harvested fact that…                                                                              | Goes to                                                                                                                                     |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| States what the unit guarantees to a consumer, traceable to a source                                | The requirement set, under the heading of its strength                                                                                      |
| Is a number chosen to satisfy a requirement (a timeout, a pool size, a cap that is not contractual) | The set, labelled **Policy**, beside the requirement it serves. Name the source constant; copy the number only when it is itself a contract |
| Is already a system guarantee                                                                       | A link from the set; never a restatement                                                                                                    |
| Is the exact shape of a contract (types, schema, OpenAPI, message format)                           | The interface specification beside the source, linked from the set                                                                          |
| Is a table, column or index                                                                         | The schema module and migrations (the interface specification); the set states what must hold about the data under Owned data               |
| Explains how or why the code does it (an algorithm, a tuning parameter, a measured trade-off)       | A comment beside the code, or a decision record                                                                                             |
| Says where things are, how to build or test                                                         | The README source map and development notes                                                                                                 |
| Says what is not built or not proven                                                                | `(not built)` on the statement when an accepted baseline exists; otherwise the README's known gaps                                          |
| Is observable product behavior                                                                      | The product page; the set links it                                                                                                          |
| Is standing, evidence or history (accepted, pass N, PASS, a commit pinned as baseline)              | Issue records and evidence. Not in the set                                                                                                  |

## Statement practice

This repository's style follows the characteristics of well-formed requirements in ISO/IEC/IEEE 29148 and the INCOSE Guide to Writing Requirements, and the sentence patterns of EARS, adapted to plain present-tense prose. The **heading** carries the strength (required behavior, invariant, bound, best effort), so statements do not use "shall", "should" or "must".

**Each statement is:**

- **Necessary:** removing it would let a consumer, a product requirement or a safeguard fail. Traceable to a source in the [authority table](#authority-what-you-may-write).
- **Singular:** one capability, constraint or bound. Split statements joined by "and also".
- **Unambiguous:** no "appropriate", "fast", "robust", "properly", "as needed", "etc.", "supports". Name the subject, the condition and the observable result.
- **Verifiable:** someone could check it by test, inspection, analysis or demonstration. If you cannot say how, it is not yet a requirement.
- **Free of implementation:** it survives replacing the internals while keeping the contract. A technology name is allowed only when it is the contract (a wire format, a provider API, a standard).
- **Complete about failure:** every capability says what happens to invalid input, refusal and failure, and what is left unchanged.

**Sentence patterns** (EARS, adapted):

| Pattern  | Shape                                                            | Example                                                                                    |
| -------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Always   | `<subject> <does>.`                                              | Every write expires.                                                                       |
| Event    | `When <trigger>, <subject> <does>.`                              | When the queue is full, a further call is refused immediately with `CodecBusyError`.       |
| Unwanted | `If <bad input or failure>, <response>; <what stays unchanged>.` | If a frame does not decode, the call fails with `CorruptContentError` and returns no text. |
| State    | `While <state>, <subject> <does>.`                               | While an effect is unresolved, the turn cannot complete.                                   |
| Optional | `Where <configured or present>, <subject> <does>.`               | Where no Redis URL is configured, the cache is disabled.                                   |

**For a library export, state the contract, not the signature:** what the caller must supply (a precondition, and what happens when it does not hold), what the call guarantees on success (the result), what it guarantees on failure (the error and that nothing changed), and whether it is safe to call concurrently. A replacement implementation may weaken preconditions and strengthen results, never the reverse.

**Bounds** carry their label: **Limit** (never exceeded, enforced) or **Objective** (measured target, with workload and percentile). Do not invent a number to fill the heading; write a Needs clarification note.

**Owned data** states what must hold about the data, not its layout: which records the unit is the authority for and how they are identified, integrity rules (uniqueness, what may never be orphaned or lost), lifecycle and retention (link [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md) rather than restating it), the access paths the unit and its consumers need, and any read-only join another unit may make. Rows and queries per operation go under Bounds.

**Not required** says what a reader might reasonably assume the unit does, and who does it instead (linked). It is how the next simplification knows what it may remove.

**Size.** A set states the contract, not the code. A small library is usually 30 to 80 lines; a domain package can be longer, organized by capability. If the set reads like a walkthrough of the source, most of it is realization.

## Self-audit

Before handing off, check each item and fix every failure. `pnpm check:trace` enforces items 11, 12, 15 and the README link of item 10 mechanically; run it for the unit first:

1. The first line names the type ("Component requirements of …"), the ID prefix, what the set owns and what it does not own.
2. Headings are those of the [requirement-set shape](../../rules/documentation.md#requirement-sets), in order; empty ones are left out.
3. Every statement is traceable (source link, consumer named, or Needs clarification).
4. No statement restates a system requirement or a provider unit's requirement; each links it instead.
5. No signature, type definition, route list, configuration value or resource name is copied when a source or interface specification exists. Policy values are labelled and point at their source.
6. No standing, evidence, history, increment scope or rationale.
7. Every capability states its failure behavior.
8. Every limit and objective is labelled; every missing consequential bound is a Needs clarification note.
9. Not required names its other owners.
10. The README links the set in its first lines and keeps the source map, development notes and known gaps; nothing unique was lost in the move.
11. Every statement that needs one has a unique ID with the set's prefix; no ID was renumbered or reused.
12. Every statement has a verification method: a specification test whose title names its ID, or `(inspection)`, `(analysis)` or `(demonstration)`.
13. The set states the declared public surface, and a public-surface test proves it against the built export map; a designed but withheld name is `(not built)` with a `todo` test, not a comment.
14. Every mechanism in the unit is exercised by a specification test or listed as a lead (unexercised, with its disposition: missing test, missing statement or removal).
15. Every specification test names only IDs that exist; every other test is an implementation test or is listed as untraced; the unit's tests pass apart from the marked expected failures of `(not built)` statements.
16. A unit that persists state has Owned data, and its schema is linked, not copied.
17. A unit with server-side logic has Services: every service file has a row, every statement of required behavior one owner, no calls in a circle, and more than four services their reason.
