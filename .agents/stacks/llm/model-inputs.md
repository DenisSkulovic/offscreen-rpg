# Model inputs | how what a model reads is written, versioned and changed

**Owns:** what counts as an input of a language model, where each kind lives, its identity and what is recorded of it, how instructions, tools, output schemas and model settings are written, and what a change of one needs. **Does not own:** how behavior is measured ([evaluation](evaluation.md)), what the agent of this project must do and which units own its parts ([model-backed units](../../project/PROJECT.md#stacks)), what telemetry may contain ([observability package](../../project/PROJECT.md#stacks)), or when a paid call is allowed ([spending](../../project/PROJECT.md#sensitive-areas)). The options and the reasoning are in the [guide](../../knowledge/ai-agent-engineering.md).

Every sentence is binding. **A guarantee is kept by code; a sentence to a model only changes how often something happens.** Authorization, limits, validity of output and which record is true are never left to an instruction.

## What counts

An **input** is anything the model reads or that shapes its answer:

| Input          | Examples                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Instructions   | The fixed instructions of the host, instructions a user or an author configures, what the loop itself says between steps |
| Tool surface   | Names, descriptions, parameter names and schemas; the text of results, page notes and refusals                           |
| Output schema  | Field names, descriptions and bounds of what the model must return                                                       |
| Material       | Retrieved documents, earlier output, skills loaded on demand                                                             |
| Model settings | Model, provider, sampling, reasoning effort, token limits, tool choice, fallback                                         |

A change of any row is a **behavior change** under [Changing an input](#changing-an-input), however small the diff.

## Where each kind lives

1. **What code depends on lives in code,** in the unit that owns what it describes: instructions that name a tool, a field or a limit, every tool description, every schema and every refusal. It changes through a pull request.
2. **What a person owns, chooses or edits as part of the product lives in the product's database,** as immutable revisions with the authorization, history and erasure of any other data of that person.
3. **Nothing the model reads is fetched at run time from a store outside the product.** A prompt store of an observation tool may hold copies to try and compare; it is never the owner, and no running process reads it.

Text for the model stands in constants and pure functions, apart from everything that reads, writes or calls, so that a reader finds every sentence a model can receive without reading logic. No instruction is assembled in a loop, a controller or a repository.

## Identity and record

- **A version is immutable.** A changed text is a new version.
- **Every input has an identity:** the revision of stored text; for text and tools in code a digest of exactly what is sent, computed from the text and schema themselves, never a number kept by hand.
- **Every stored model call names the identities of all its inputs,** the model and provider that actually answered and the settings that were sent. Two calls that differ in one input differ in the record.
- **A run pins its stored text when it is admitted** and finishes on it: no later step reads "the latest". What comes from code, such as a tool, is taken at each call, and each call records exactly what it was sent. A call that was recorded and not yet sent is never sent with anything else.
- **The composed request is kept** where the [rules on content](../../project/PROJECT.md#stacks) allow it, so that a person can read what the model received.

## Instructions

- **One owner for each behavior.** Before a sentence is added, name the layer that owns the behavior: the host's fixed instructions state authority, the tools, the form of the result and invariants that hold for every configuration; a configurable text states taste, tone and direction. A preference never enters the fixed instructions.
- **Say what is wanted and why,** in plain sentences, at the level of a careful briefing. No list of special cases grown from single failures, and no capital letters for emphasis.
- **Name only what exists.** Every tool, field and limit an instruction names is taken from, or tested against, the definition it names. A limit in a sentence is composed from the constant that code enforces.
- **Mark material as material.** Documents, earlier output and a user's text are set apart by a delimiter and a sentence that says what they are. That lowers a rate and protects nothing ([hostile text](#hostile-text)).
- **Never promise the model something code does not do,** and never ask it for something code could compute.
- **Add from evidence, remove from evidence.** A sentence enters with the case that showed its need. A sentence whose removal changes no case may be removed, unless a requirement names what it says: a small set of cases does not show every need.

## Tools

- **A tool does one whole job.** Prefer a few tools that each finish something to one tool for each operation underneath. Two tools never offer the same thing.
- **The name says the resource and the act,** with one prefix for the tools of one resource.
- **The description says when to use it, what comes back and its bounds,** for a reader with no access to the source. Parameter names are unambiguous.
- **Input is checked as hostile before any effect.** The schema is as strict as the provider can express, and the code checks the rest.
- **A result serves the next decision:** readable identifiers, only what is needed, a stated bound. A cut result says how to get the rest.
- **A refusal instructs:** what was wrong, and what to do instead. Never a raw error, a stack or an internal code alone.
- **A tool acts for the user and object of the current run, fixed by the host.** No identifier from the model widens that.
- **A transcript decides whether a tool is good.** Repeated near-identical calls, invalid parameters and detours are defects of the tool and are recorded as such.

## Output schema

The schema sent to the model is an interface for its task, not the stored shape. It holds no field that code can derive, bounds references and ranges as far as the provider can express, and is compiled into the internal shape by code. Code validates the meaning afterwards in every case. A schema enforces validity and authority, never a style.

## Model settings

- **The exact model is named in one place** and pinned to a version where the provider offers one.
- **Every setting that is sent is sent on purpose.** A setting left to the provider's default is named as such where the model is configured.
- **No silent fallback.** Where the unit's requirements allow a fallback at all, another model or provider answers only when it passed the same [evaluation](evaluation.md), and the record names who answered.
- **The date on which the provider retires the model is known** and stands where the model is configured.

## Hostile text

- **Everything the model reads may try to instruct it.** No wording and no filter prevents that.
- **Reading untrusted text widens nothing.** The model can cause only what the tools of the run allow for its user and object, whatever the text says.
- **One context never combines private data of one party, text from another party and a way to send data out.**
- **What the model returns is untrusted input** to whatever stores, renders or executes it.

## Changing an input

1. **Name the input and its owner,** and read the recorded runs that show the need ([runtime evidence](../../rules/runtime-evidence.md)).
2. **Name the cases:** the one the change is for, and one that legitimately wants the opposite.
3. **Change the narrowest owning input.**
4. **Prove the harness** with its specification tests. A test of wording proves what code relies on: that named tools exist, that a limit matches its constant, that a required sentence is composed for the right kind of step. It does not freeze prose. Where no such test can fail for a change of wording, the statement that owns the wording is verified by `(analysis)`, which is the measurement of step 5, recorded in place of the failing and the passing run ([red](../../rules/test-driven-development.md)).
5. **Measure the behavior** as [evaluation](evaluation.md#what-a-change-needs) says for this kind of change, or report it as not measured where that rule says so.
6. **Say in the pull request** which input changed, the identities before and after, what was measured and what was not.

A change of a model, a provider or a setting is step 5 for the whole set of cases.
