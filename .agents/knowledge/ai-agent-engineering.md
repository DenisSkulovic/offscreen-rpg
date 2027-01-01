# AI agent engineering: prompts, tools, evaluation and change

**For:** tech lead, developer of a model-backed feature, prompt or tool author, test strategist, observability designer and reviewer. **Trigger:** a product feature in which a language model decides, writes or calls tools: a new or changed prompt, tool, skill, model, sampling setting or context rule; a claim that the output got better or worse; a proposal for a prompt registry, an evaluation tool, a judge model or an A/B test. Not for the coding agents that work on the repository ([the harness](../HARNESS.md) owns those), and not a primer for an edit that changes no model-facing word.

**Navigate:** [premise](#engineering-premise) · [what the model reads](#1-everything-the-model-reads-is-the-program) · [where prompts live](#2-where-prompts-live) · [tools](#3-tools-are-an-interface-for-a-reader-that-cannot-ask) · [context](#4-context-is-a-budget) · [evaluation](#5-evaluation-is-a-process-before-it-is-a-tool) · [graders](#6-graders) · [agents](#7-what-is-different-about-an-agent) · [when it runs](#8-when-each-evaluation-runs) · [live traffic](#9-live-traffic-monitoring-and-experiments) · [observation](#10-what-to-record) · [hostile text](#11-hostile-text) · [models change](#12-models-and-providers-change-under-you) · [maturity](#13-the-order-in-which-a-team-grows-into-this) · [evidence](#14-design-and-review-evidence).

## Engineering premise

This page explains; the binding rules of the project's [stacks](../project/PROJECT.md#stacks) decide, and the project's own requirements say what its agent must do.

A model-backed feature has two parts with different kinds of truth. The **harness** (the loop, the tools, admission, limits, validation, storage, money) is ordinary software: it is specified, and a test proves it. The **behavior** of the model inside it is an empirical property of one model, one set of words and one set of tools: it has a rate, not a truth value, and only measurement shows it. Most failures of teams come from treating one as the other: unit tests that "prove" the writing is good, or a vague hope where a deterministic refusal was needed.

Two consequences carry the rest of this guide:

- **Every hard guarantee belongs to the harness, in code.** Authorization, spending limits, output validity, which record is the truth. A sentence in a prompt lowers a failure rate; it guarantees nothing.
- **Every claim about behavior needs a measurement that could have come out the other way:** fixed cases, a recorded version of everything the model read, repeated trials and a grader that somebody checked.

## 1. Everything the model reads is the program

The system instructions are the smallest part of what steers a model. The full list:

| What the model reads                                               | Usually authored in | Commonly forgotten because              |
| ------------------------------------------------------------------ | ------------------- | --------------------------------------- |
| System or host instructions                                        | Code                | It is the only part called "the prompt" |
| User-configurable instructions (a persona, a profile, a style)     | Data                | It is "content"                         |
| Tool names, descriptions, parameter names and schemas              | Code                | They look like types                    |
| Tool results, page notes, refusals and error messages              | Code                | They look like error handling           |
| Reminders and corrections the loop itself inserts                  | Code                | They are three lines in a loop          |
| Skills or other instructions loaded on demand                      | Data or files       | They are "assets"                       |
| Retrieved documents and earlier output                             | Data                | They are "state"                        |
| The output schema and its field descriptions                       | Code                | It looks like a DTO                     |
| Model, provider, sampling settings, reasoning effort, token limits | Configuration       | They are "infrastructure"               |

A change to any row can change behavior as much as a change to the first. So all of them are **behavior-affecting inputs**: each has an identity (a version or a digest), the identity of all of them is recorded with every model call, and a change to any of them is judged like a change to code whose tests are the evaluations.

**Counterexample to "we only changed a type":** renaming a tool parameter from `query` to `text` changed how often the model searched before writing. Nothing failed to compile and no test failed.

## 2. Where prompts live

The question "code or a prompt registry" is really five questions, and the answers differ by row of the table above.

| Axis           | Pulls toward code (Git)                                                         | Pulls toward stored data or a registry                                 |
| -------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Who edits      | Engineers                                                                       | Writers, product people, end users                                     |
| Coupling       | Code parses the output, binds the tools or checks the schema the words describe | Free text with no parser behind it                                     |
| Change cadence | With the release                                                                | Several times a day, without a deployment                              |
| Exposure       | Everyone at once is acceptable                                                  | Gradual, per segment, or per user choice                               |
| Running work   | Short requests                                                                  | Long or durable runs that must finish on the wording they started with |

**What practitioners agree on, wherever the text lives** (a project's rules decide what binds it):

- **A version is immutable.** A change makes a new version; nothing edits one in place.
- **Each call records the version** of every part it was composed from. Without it, no output can be traced to its cause and no comparison is sound.
- **Promotion is separate from authoring.** A version becomes the one in use through a deliberate step (a merge, a tag, a pin), after its evaluation, and the step can be undone.
- **A run pins its versions at its start.** A durable workflow that reads "the latest" inside a later step silently changes wording in mid-run, and a replay then computes something else than the first execution did.
- **The words and the code that depends on them move together.** Instructions that name a tool, a field or a limit are one unit with that tool, field and limit.

**The options:**

| Option                                                                                                  | Fits                                                                                                             | Costs and failure modes                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prompt text in code, as named builder functions with typed arguments                                    | Engineer-edited wording that is coupled to tools and parsers; the mainstream default for an engineering-led team | Every wording change is a deployment; non-engineers cannot edit                                                                                                                         |
| Versioned rows in the product's own database                                                            | Wording that is product data: chosen, edited or owned by users; needs authorization, history and erasure anyway  | The team builds versioning, pinning and review itself                                                                                                                                   |
| A prompt registry of an observability platform, fetched at run time                                     | Non-engineer editors, frequent changes, labels such as staging and production                                    | A network dependency in the request path (needs a cache, a fallback and a startup fetch); drift between fetched words and deployed parser; a second authority beside Git; harder replay |
| Registry as a workbench only: copies are tried there, the source of truth stays in code or the database | Teams that want a playground and side-by-side comparison without a run-time dependency                           | Manual or scripted synchronization; the copy can go stale                                                                                                                               |

Credible practitioners disagree on the third row. Those who build evaluation-led products mostly keep prompts in Git, because a registry cannot run the application's own code and adds an indirection. Platform vendors recommend their registries. One large provider withdrew its hosted prompt objects and told its users to move the text into code. Treat a vendor's recommendation of its own registry as marketing until one of the axes above actually holds.

**Changed-constraint counterexample:** the product lets each customer edit its agent's instructions. Now the editor is not an engineer, the change must not need a deployment, and erasure and authorization apply. That text belongs in the product's database with immutable revisions, and neither Git nor a vendor's registry can be its owner.

## 3. Tools are an interface for a reader that cannot ask

A tool is read by a model that sees only its name, description and schema, at the moment of choosing. Design it as for a capable new colleague with no access to the source.

- **Few tools that each do a whole job.** A tool per endpoint makes the model do the orchestration and spend context on intermediate results. Overlapping tools make the choice itself a source of error.
- **Names carry the grouping:** a common prefix for the tools of one resource.
- **Descriptions state when to use the tool, what it returns and its limits.** Parameter names are unambiguous (`user_id`, not `user`).
- **Results are for the next decision, not for a log:** readable identifiers over opaque ones, only the fields that matter, a bounded size, and on truncation a sentence that says how to get the rest.
- **A refusal instructs.** It says what was wrong and what to do instead, with an example where the form is not obvious. A raw error or a bare code costs a step or a loop.
- **Input is validated as hostile** and refused before any effect, because the model will eventually send every malformed shape.

**How to tell that a tool is badly designed:** read transcripts. Repeated calls with small variations, invalid parameters, a search followed by the same search, and long detours around a tool are findings against the tool, not against the model.

A change to a tool's description is a prompt change (section 1) and is evaluated as one.

## 4. Context is a budget

Every token the model reads competes for its attention, and quality falls as the context fills long before the limit is reached. Aim for the smallest set of high-signal tokens.

| Technique                          | What it does                                                                                             | Watch for                                                            |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Instructions at the right altitude | Say what matters and why, between a brittle list of if-then rules and vague advice                       | Rules added for one observed failure that harm ten other cases       |
| Just-in-time retrieval             | Give identifiers and a way to read; load a text only when it is needed                                   | A fact that is stored but never selected; selection is not inclusion |
| Notes outside the context          | The agent keeps files of what it must remember and reads them back                                       | Notes that are never revised become false                            |
| Compaction                         | Summarize or drop old turns; dropping old tool results is the safe first step                            | A summary that loses the one constraint that mattered                |
| Sub-agents                         | A helper explores in its own context and returns a short result                                          | Cost, and authority that widens by accident                          |
| Skills                             | Instructions packaged with progressive disclosure: a line always, the body on demand, files on reference | A skill that nobody evaluates is an untested prompt                  |

Start minimal and add from observed failures, with the cases that show them. Remove scaffolding when a newer model no longer needs it: a harness grows around the weaknesses of the model it was built for.

## 5. Evaluation is a process before it is a tool

The most common mistake is to start with a dashboard and generic scores. The accepted order:

1. **Read the outputs.** Take around a hundred varied runs, write a free note on each that disappoints, and stop when no new kind of failure appears. One person who owns the quality bar does this, not a committee.
2. **Group the notes into named failure modes and count them.** This is the product's own taxonomy. It decides what is worth measuring; nothing bought or downloaded can replace it.
3. **Fix what is a plain defect** (a missing instruction, a broken tool) without building a measure for it.
4. **Build a grader for each failure mode that remains and matters,** the cheapest kind that is truthful ([graders](#6-graders)).
5. **Keep the cases** as a dataset, run them on every relevant change, and add each new failure seen in use.

**Datasets.** Cases come from real failures first, then from deliberate coverage (typical, edge, adversarial), then from synthetic generation along named dimensions. Synthetic cases show what can go wrong, never how often it does. Each case states its input, its starting state and what must and must not be true at the end. Include cases where the right behavior is to **not** act. Keep a held-out set that no prompt was tuned against, or the prompt is fitted to its own test. Twenty to fifty cases drawn from real failures are a good start for an agent; that number detects only large differences.

**Avoid** generic scores such as "helpfulness" or "coherence", and text-overlap metrics, as measures of quality: they move without the product getting better.

## 6. Graders

| Grader                                                | Good for                                                                                                                                  | Limits                                                            |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Code: assertions on the output and on the final state | Everything that can be stated exactly: validity, a required or forbidden effect, limits, references that resolve, a fact that must appear | Cannot judge taste                                                |
| Human                                                 | The quality bar itself; calibrating the other graders                                                                                     | Slow, expensive, and the criteria drift while grading             |
| Model as judge                                        | One narrow, named failure mode that code cannot check                                                                                     | Wrong in its own ways; must be calibrated; costs a call           |
| Pairwise comparison                                   | "Which of two is better", where an absolute score has no anchor                                                                           | Position bias: judge both orders; length and self-preference bias |

- **Prefer pass or fail with a written reason** to a scale of one to five: nobody can say what a 3 means, and a binary verdict forces the criterion to be stated. Rubric scales with anchored examples and pairwise comparison are defensible where the decision really is "which is better".
- **One judge per failure mode.** A judge that scores everything scores nothing.
- **A judge is itself a model feature and needs its own evidence.** Label a few hundred outputs by hand, split them, develop the judge's prompt on one part and measure it on another. Report how many real failures it catches and how many good outputs it passes, separately: plain agreement misleads when failures are rare. Re-measure when the judge's model changes.
- **Give the judge a way to say it cannot tell.**
- **The judge is not the model under test marking its own work.** Self-assessment is lenient.

A grader that never fails or always fails is broken, or the case is. Zero percent usually means a broken task, not a hopeless model.

## 7. What is different about an agent

- **Grade the outcome, not the claim and not the path.** The agent saying "done" is not the state being right. Check the state of the environment at the end. Many paths are valid, so an exact expected sequence of tool calls fails good runs; use the path for diagnosis and for hard constraints (a forbidden tool, a budget).
- **Run each case several times.** One success is not a rate. For something users rely on, ask how often **every** trial passes: three quarters per trial is well under half for three in a row.
- **Each trial starts from a clean, identical state.** Leftover files, shared rows and cached answers make trials depend on each other and scores meaningless. Resource limits of the runner move results too.
- **Two kinds of suite.** A capability suite starts with a low pass rate and shows progress. A regression suite stays near full marks and shows breakage. Cases move from the first to the second as they become reliable. A suite at full marks no longer measures improvement.
- **Read the transcripts.** The number says that something changed; only reading says whether the agent or the grader was wrong.
- **Creative and long-running work has no ready benchmark.** Break quality into checkable parts: consistency with established facts, adherence to each stated instruction, and respect for the user's choice, each binary; use pairwise comparison for overall preference; test late behavior by replaying a real prefix and grading the next step.

## 8. When each evaluation runs

| When                                       | What                                                                                                     | Cost                                                       |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Every change, automatically                | Tests of the harness with a scripted or recorded model: loop, tools, validation, graders themselves      | Free. **It proves the harness, never the model's quality** |
| Every change to a behavior-affecting input | The dataset with the real model, several trials, compared with the stored result of the previous version | Paid; bounded by a stated ceiling                          |
| Before a model or provider change          | The same, for both models, plus the judges' own calibration if the judge changes                         | Paid                                                       |
| Periodically                               | A sample of real runs, read by a person; new failures become cases                                       | Attention                                                  |

- **A recorded model response is keyed on the whole request.** A changed prompt then misses the recording instead of passing on an answer to the old one.
- **Compare paired.** The same cases under both versions, with the difference per case; report the number of trials and an interval, not two averages. With a few dozen cases only a large difference is real.
- **Separate what blocks a release from what is tracked.** Hard constraints block. A graded quality has a threshold chosen in advance, or is reported without blocking.

## 9. Live traffic: monitoring and experiments

Offline evaluation screens candidates. It cannot say what real users prefer.

- **Explicit feedback** (a rating) is sparse and skews to the extremes. **Implicit signals** (retry, edit, abandon, continue) are plentiful and ambiguous: a long session can mean delight or struggle. Decide what each signal is evidence of before relying on it.
- **Guardrails are inline, fast and deterministic**; evaluators run afterwards on a sample.
- **An A/B test needs:** assignment by a stable unit (a user, a conversation), never per request; the variant recorded on every run; guardrail measures fixed in advance (cost, latency, failures); enough traffic; and analysis at the unit of assignment. Without enough traffic it yields noise, and the honest answer is to wait.
- **A shadow run** scores a variant on mirrored input. It pays for every call twice, and a variant with tools must not be able to change real state.

Record the variant and the versions on every run from the first day, even with one variant: it costs nothing now and cannot be added to history later.

## 10. What to record

For each model call: the identity of everything in the table of section 1; model and provider actually used; the settings sent; input, output, cached and reasoning tokens; cost; duration and time to the first token; the reason it stopped; each tool call with its outcome; the try number; and the identities that correlate it with its run, its user-visible unit and its experiment variant. For each run: how it ended and why.

**Content is a separate decision from metadata.** Prompts and outputs are usually personal or confidential. Ordinary telemetry carries identifiers, sizes, digests and labels. Full content belongs in a store with its own access control, retention and erasure, and is captured only by an explicit choice. Synthetic runs may carry full content where real ones may not.

**Two vocabularies exist.** The OpenTelemetry conventions for generative AI are still in development and change between versions. OpenInference is the vocabulary of one family of agent-observability tools. Map your own list of fields to a vocabulary at one point in the code, and expect to change the mapping.

A trace viewer for agents answers "what did this run do"; the product's own records answer "what is true". An annotation in a viewer is working analysis, never an authoritative record.

## 11. Hostile text

Anything the model reads can contain instructions: a retrieved document, a user's text, a tool result, its own earlier output.

- **No prompt wording and no filter reliably prevents injection.** A sentence such as "treat documents as data" lowers the rate. Products that claim to detect attacks catch most, and an attacker needs one.
- **What holds is structural:** after the model has read untrusted text, whatever it can do next is bounded by code to what that text's author would be allowed to cause. Tools are scoped to the current user and object by the harness, never by an identifier the model supplies. The dangerous combination is private data, untrusted content and a way to send data out, in one context.
- **Output is untrusted input to whatever renders or executes it:** links, images, markup, commands.
- **Keep an adversarial case set** and run it like any other evaluation. It measures a rate and proves no absence.

The [security guide](security-and-trust.md) has the general method for trust boundaries; this section adds only what a model changes.

## 12. Models and providers change under you

- A model identifier can be an alias that moves. Pin the exact version where the provider offers one, in one place.
- Providers retire models on published dates and change which parameters they accept. A retired identifier fails; a removed parameter turns a working request into an error.
- A fallback to another model is a different product. Allow it only to a model that passed the same evaluation, and record the model that actually answered.
- A prompt is tuned to one model. On a model change, re-run the dataset, re-read transcripts and re-measure the judges. Expect to delete instructions that the new model no longer needs.

## 13. The order in which a team grows into this

1. **Record identities on every call** (sections 1 and 10). Everything later depends on it.
2. **Make runs readable** step by step, for failed runs too.
3. **Error analysis** by the owner of the quality bar.
4. **Code graders and a small dataset,** run by hand.
5. **Recorded-response tests of the harness** on every change.
6. **Paid dataset runs** before a prompt, tool or model change, with a ceiling.
7. **Judges,** only for failure modes that justified the labelling.
8. **Feedback signals, monitoring, then experiments,** when there is traffic.

Skipping to step 7 or 8 produces numbers that nobody can interpret.

## 14. Design and review evidence

A proposal that changes what a model reads, or that claims a change in its behavior, provides:

| Item             | Expected evidence                                                                    |
| ---------------- | ------------------------------------------------------------------------------------ |
| The claim        | Which behavior, for which cases, and what result would show it false                 |
| The owning layer | Which row of section 1 owns the behavior, and why not a neighbor                     |
| Hard or graded   | Which parts are guarantees (and where code enforces them) and which are rates        |
| Cases            | The fixed cases, including one that wants the opposite behavior, and how many trials |
| Grader           | Its kind, and for a judge its measured agreement with a person                       |
| Identities       | The versions compared, as recorded on the calls                                      |
| Cost             | Calls and ceiling of the measurement                                                 |
| Reversal         | What result or changed constraint would make another option win                      |

**Three realistic exercises:**

- **The fix that moved the problem.** An instruction is added so that the agent stops inventing facts. The target case passes. Show what happened to the case where invention is wanted, and to the pass rate over five trials instead of one.
- **The judge nobody checked.** A judge reports 92% good. On fifty hand-labelled failures it passes thirty. State what the 92% is worth and what must happen before the number is quoted again.
- **The prompt that changed in mid-run.** A registry prompt is edited while a durable run waits for input. Its next step fetches the latest version. Trace what the run's record now claims, and name the smallest change that makes it true.

**Owners in the project:** the [requirements](../project/PROJECT.md#places) of the unit that runs the agent and of the one that owns its instructions; the [testing guide](testing-and-quality-evidence.md#evaluating-nondeterministic-ai-without-pretending-certainty) for the claim a test may make; the [observability guide](observability-and-production-diagnostics.md) for signals.

Primary: Anthropic, [Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents), [Writing tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents), [Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents), [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents); OpenAI, [Evaluation best practices](https://developers.openai.com/api/docs/guides/evaluation-best-practices); Husain and Shankar, [evals FAQ](https://hamel.dev/blog/posts/evals-faq/) and [LLM judges](https://hamel.dev/blog/posts/llm-judge/); Yan, [An LLM-as-judge won't save the product](https://eugeneyan.com/writing/eval-process/); Shankar and others, [Who validates the validators?](https://arxiv.org/abs/2404.12272); Miller, [Adding error bars to evals](https://arxiv.org/abs/2411.00640); OWASP, [Prompt injection](https://genai.owasp.org/llmrisk/llm01-prompt-injection/) and the [Top 10 for agentic applications](https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/); Beurer-Kellner and others, [Design patterns for securing LLM agents against prompt injections](https://arxiv.org/abs/2506.08837); [OpenTelemetry conventions for generative AI](https://github.com/open-telemetry/semantic-conventions-genai); [OpenInference conventions](https://openinf.dev/spec/attributes/semantic-conventions.html).

**Scope:** professional knowledge for coding-agent design and review, not permission to call a paid model, to store prompts or outputs, to add an evaluation tool or to change a prompt.
