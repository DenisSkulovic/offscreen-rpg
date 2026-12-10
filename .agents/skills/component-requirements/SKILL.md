---
name: component-requirements
description: Write, refine or audit the requirement set of one unit (a package, an app, a tool or an infrastructure unit), from its product, system and consumer sources, in the repository's requirement-set shape. Not for system requirements in docs/system or for product pages.
---

# Component requirements

Use this skill to write or refine **one unit's** requirement set: a package, an app, a tool or an infrastructure unit. The rules that bind the result are owned elsewhere and apply unchanged:

- [Requirement sets](../../rules/documentation.md#requirement-sets): the headings, the vocabulary (limit, objective, policy, best effort) and where requirements come from.
- [Technical documentation](../../rules/technical-documentation.md): the type boundaries (type 2 component requirements, type 3 interface specification, type 6 README) and the compliance audit.
- [Where requirements live](../../../REPOSITORY-STRUCTURE.md#where-requirements-live): placement.

This skill is the procedure and the writing practice. [assets/REQUIREMENTS.md](assets/REQUIREMENTS.md) is the template. [Text Versioning](../../../packages/foundation/text-versioning/CONTRACT.md) is the worked example: a small unit with a persisted format, policy values, a bound, best effort and exclusions.

## Authority: what you may write

Writing a requirement set is documentation work. It does not change behavior, and you may not use it to change behavior.

| A statement whose source is…                                                                                 | You may…                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| A product requirement, a system requirement, an accepted decision, an external standard or provider contract | Write it and link the source.                                                                                                  |
| What a real consumer relies on (it imports the export, parses the format, depends on the error)              | Write it and name the consumer. A consumer-relied contract is a requirement.                                                   |
| A necessary consequence of one of the above (a derived local requirement)                                    | Write it and link what it derives from.                                                                                        |
| **Only** the current code or tests                                                                           | **Do not promote it.** Write it with a `> **Needs clarification:**` note, or list it for the owner. Never delete the behavior. |
| A new capability, a narrower guarantee or a changed contract                                                 | Stop. That is a requirements change for the owner ([who decides](../../../AGENTS.md#who-decides)).                             |

Every statement in the set must be traceable to the first three rows. A statement you cannot trace is a question, not a requirement.

## Procedure

1. **Fix the boundary.** Name the unit, its kind (table below), its public surface (`package.json` `exports`, routes, CLI, chart values, persisted tables or formats) and its real consumers. Compute consumers from the import graph; do not trust a README's list.
2. **Read the sources before the code.** In this order:
   - the product pages the unit realizes ([product specification](../../../docs/product/README.md));
   - every [system concern](../../../docs/system/README.md) that constrains it (search the concern pages for the unit's responsibilities, not its name);
   - its entry in the [building blocks view](../../../docs/architecture/building-blocks.md) and the [information view](../../../docs/architecture/information.md) for what it owns;
   - accepted decision records that name it;
   - the unit's existing `README.md`, `REQUIREMENTS.md` or `CONTRACT.md`, as **claims to check**, not as authority.
3. **Harvest.** Read the exports, the persisted schema and how each consumer uses the unit. List candidate statements, each with its source. Code and tests are evidence here: they show what exists and what consumers rely on.
4. **Classify** every harvested fact using the table in [classification](#classification). Most facts in an existing README are not requirements.
5. **Write** the set from the [template](assets/REQUIREMENTS.md), following [statement practice](#statement-practice). Group required behavior by capability. Open each group with its source when it is not the unit's own purpose ("Constrained by …").
6. **Move, don't drop.** Content that is not a requirement goes to its home in the same change: source map and known gaps to the README, rationale to a code comment or decision record, operating steps to the README's operating section or a guide. Retire the old document only after every unique claim has a home.
7. **Link the set** from the README's first lines: `Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).` Rename nothing: an existing `CONTRACT.md` keeps its name.
8. **Self-audit** with the [checklist](#self-audit) and fix every failure.
9. **Hand off** a short list: statements with a Needs clarification note, statements traced only to a consumer (for the owner to confirm), content you moved and where, and behavior you found that no source requires.

One unit per change. Work from providers to consumers (foundation, platform, then domain, web, apps, tools), so that a consumer's set can link to its providers instead of restating them.

## Unit kinds: what the public contract is

| Kind                                                     | Its requirements state                                                                                                                                                                                     | They do not state                                                                                             |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **Library package** (foundation, platform, ai, commerce) | The semantics of each export a consumer uses: preconditions, result, failure (which error, and that nothing happened), concurrency and limits. Persisted formats it writes or reads.                       | Function signatures (the types are the interface specification), internal modules.                            |
| **Domain package**                                       | Its commands and reads: who may call them, what they establish, what is refused, idempotency, the state it is the authority for, events it emits.                                                          | Product behavior the user observes: link the product page that owns it.                                       |
| **Web package**                                          | Which product pages and states it realizes (link them), the state each screen must handle (loading, empty, refused, failed, stale), accessibility, what it may hold in the browser and for how long.       | Visual design, component trees, copy already owned by the product page.                                       |
| **App** (`web`, `api`, `worker`)                         | What it composes and exposes: the capabilities it hosts, its HTTP or task contract (linked to the interface specification), configuration it requires and refuses, start, readiness and shutdown behavior. | Product logic (it lives in packages), route lists, environment variable tables.                               |
| **Tool**                                                 | The command's contract: inputs, outputs, exit status, what it may change and the guards that refuse an unsafe target, idempotency and re-run behavior.                                                     | Flags and usage text (`--help` and the source are the reference).                                             |
| **Infrastructure unit**                                  | The service it provides to its consumers: guarantees, bounds, durability and recovery, what its operator can observe and control, which environments it serves.                                            | Chart values, resource names, versions, commands. They live in the source and the README's operating section. |

## Classification

| A harvested fact that…                                                                              | Goes to                                                                                                                                     |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| States what the unit guarantees to a consumer, traceable to a source                                | The requirement set, under the heading of its strength                                                                                      |
| Is a number chosen to satisfy a requirement (a timeout, a pool size, a cap that is not contractual) | The set, labelled **Policy**, beside the requirement it serves. Name the source constant; copy the number only when it is itself a contract |
| Is already a system guarantee                                                                       | A link from the set; never a restatement                                                                                                    |
| Is the exact shape of a contract (types, schema, OpenAPI, message format)                           | The interface specification beside the source, linked from the set                                                                          |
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

**Not required** says what a reader might reasonably assume the unit does, and who does it instead (linked). It is how the next simplification knows what it may remove.

**Size.** A set states the contract, not the code. A small library is usually 30 to 80 lines; a domain package can be longer, organized by capability. If the set reads like a walkthrough of the source, most of it is realization.

## Self-audit

Before handing off, check each item and fix every failure:

1. The first line names the type ("Component requirements of …"), what the set owns and what it does not own.
2. Headings are those of the [requirement-set shape](../../rules/documentation.md#requirement-sets), in order; empty ones are left out.
3. Every statement is traceable (source link, consumer named, or Needs clarification).
4. No statement restates a system requirement or a provider unit's requirement; each links it instead.
5. No signature, type definition, route list, configuration value or resource name is copied when a source or interface specification exists. Policy values are labelled and point at their source.
6. No standing, evidence, history, increment scope or rationale.
7. Every capability states its failure behavior.
8. Every limit and objective is labelled; every missing consequential bound is a Needs clarification note.
9. Not required names its other owners.
10. The README links the set in its first lines and keeps the source map, development notes and known gaps; nothing unique was lost in the move.

## Industry basis

- ISO/IEC/IEEE 29148:2018, _Requirements engineering_: characteristics of individual requirements (necessary, appropriate, unambiguous, complete, singular, feasible, verifiable, correct, conforming) and of sets (complete, consistent, feasible, comprehensible, able to be validated).
- INCOSE, _Guide to Writing Requirements_ (v4, 2023): the rules behind those characteristics.
- Mavin et al., _Easy Approach to Requirements Syntax_ (EARS): the five sentence patterns.
- Meyer, _Design by Contract_: preconditions, postconditions and invariants for library interfaces, and the substitution rule.
