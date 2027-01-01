# Phoenix | what is sent to it and what each part is used for

**Owns:** the role of Phoenix, what is sent to it and in which vocabulary, how projects, sessions, datasets, experiments and annotations are used, which of its parts stay off, and how it is upgraded and read. **Does not own:** the service and its guarantees ([Phoenix of this project](../../project/PROJECT.md#stacks)), the tracer and what a trace may contain ([observability package](../../project/PROJECT.md#stacks), [rules on content](../../project/PROJECT.md#stacks)), what an evaluation must contain ([evaluation](../llm/evaluation.md)), the general logs, metrics and traces ([Grafana content](../grafana/grafana-content.md)), or when a paid call is allowed ([spending](../../project/PROJECT.md#sensitive-areas)).

Every sentence is binding. Phoenix is an open-source program for following and comparing the work of AI agents. What it offers changes with each version: before you rely on a feature, read the [documentation](https://arize.com/docs/phoenix) and the [release notes](https://arize.com/docs/phoenix/release-notes) of the version that [runs here](../../project/PROJECT.md#stacks).

## Its role

**Phoenix is a workbench: the place where a developer follows what an agent did and compares one evaluation run with another.**

- **It is never a record.** What is true, what was charged and what was published is decided by the product's own stores. A mark or a score in Phoenix is working analysis.
- **Nothing in the product reads it.** No running process fetches a prompt, a dataset or a decision from Phoenix, and every process works the same with Phoenix stopped.
- **Nothing is kept safe in it.** Traces go by its retention, and the marks on them and on their steps go with them; datasets, experiments and the marks on their trials stay until somebody deletes them or the service's data is removed. Whatever must last (a case, a label a judge is measured on, the result of a run that later runs are compared with) is kept in the repository or in the product.

## What each part is used for

| Part of Phoenix                                                           | Use here                                                                                                                                  |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Traces, sessions                                                          | Follow one run step by step, failed runs included; see where tokens, cost and time went                                                   |
| Filters, metrics of a project                                             | Find the runs with a property: a tool, a stop reason, an input identity                                                                   |
| Annotations                                                               | The [reading round](../llm/evaluation.md#graders) and the labels that a judge is measured against, on runs whose text may be there        |
| Datasets                                                                  | An upload of the case files of the repository, made by the run. Never the owner of a case                                                 |
| Experiments                                                               | Each evaluation run, with its trials; the comparison of a run with the run of the version before                                          |
| Prompts                                                                   | Not used. [Model inputs](../llm/model-inputs.md#where-each-kind-lives) names the owners; at most copies to try, when the playground is on |
| Playground, span replay                                                   | Off. They need a model provider's key inside Phoenix and a way out of its network                                                         |
| Evaluators that run in Phoenix, on arriving traces or on a dataset        | Off, for the same reason. Graders are code of the repository and run beside the cases                                                     |
| Ready-made evaluators (hallucination, correctness, toxicity and the like) | Not used as a measure of quality ([graders](../llm/evaluation.md#graders))                                                                |
| Built-in assistant, MCP server, sandboxes for code                        | Off                                                                                                                                       |
| REST API, command line client                                             | Reading and uploading by a developer or a coding agent ([reading](#reading-it))                                                           |

Turning on a part that is off changes the service's requirements first. A part that calls a model also needs the [spending rule](../../project/PROJECT.md#sensitive-areas) to allow it.

## What is sent

- **Agent spans go to Phoenix through a tracer of their own,** apart from general telemetry, so that the two sets of content rules cannot mix.
- **The vocabulary is [OpenInference](https://openinf.dev/spec/attributes/semantic-conventions.html),** declared as a closed list by the unit that runs the agent. A span with anything undeclared is dropped whole.

| What happened        | Span kind   | Carries                                                                                                                                                                                              |
| -------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One run of the agent | `AGENT`     | How it ended and why, its try, its [input identities](../llm/model-inputs.md#identity-and-record), its variant                                                                                       |
| One model call       | `LLM`       | `llm.model_name` and `llm.provider` as they answered, `llm.token_count.*` with cached and reasoning tokens, cost, the stop reason, `llm.prompt_template.version` as the identity of the instructions |
| One tool call        | `TOOL`      | The tool's name, its outcome, sizes                                                                                                                                                                  |
| One grader's verdict | `EVALUATOR` | The grader's name and version, the verdict                                                                                                                                                           |

- **`session.id` groups the runs of one unit that a user sees** (a conversation, a document), so that its whole course is one session. It is an identifier of that unit, never of a person; `user.id` is not sent.
- **The tracer's vocabulary must be able to carry an attribute.** The [observability package](../../project/PROJECT.md#stacks) decides which kinds of value exist; an attribute of a kind it does not admit is not sent until its requirements admit it.
- **Identities, sizes, counts and closed labels only,** unless the [rules on content](../../project/PROJECT.md#stacks) allow the text of that kind of run. `llm.prompt_template.template`, its variables, input and output values are content.
- **Automatic capture is switched off where a library offers it,** and a test reads the exported spans of a run and fails on any text of the run. A library's promise to hide content is not evidence.
- **One project in Phoenix for each kind of source,** named by the sender: runs of the developed product, and evaluation runs. They are never mixed, because they may differ in what content they carry.

## Datasets and experiments

- **A dataset and an experiment hold only what the [rules on content](../../project/PROJECT.md#stacks) allow for that kind of run.** Where they allow no text, a dataset holds the identifiers of the cases and an experiment holds verdicts, counts and identities, and the text is read where those rules say.
- **A case is a file of the repository.** The run uploads the cases as a dataset; nobody edits a dataset in the interface. A run worth keeping as a case is written as a file first.
- **An evaluation run is recorded as an experiment** through the test runner integration of the Phoenix client, with its trials as repetitions and the input identities, the dataset's version and the graders' versions in its metadata.
- **Recording is optional.** With Phoenix stopped or recording switched off the run gives the same verdicts, and a failed upload never changes a result.
- **The comparison of two runs is read in Phoenix and stated in the pull request** with the numbers [a run](../llm/evaluation.md#a-run) must state.

## Annotations

- **Each kind of mark has a named configuration:** a verdict of pass or fail with a reason, or a free note. No scale without stated anchors.
- **A mark names who or what made it** through its identifier. Two marks with the same name and no distinct identifier overwrite each other.
- **Labels that a judge is measured against are exported into the repository** before they are used.

## Reading it

- **By identity:** start from the run's identifier, as for any [runtime evidence](../../rules/runtime-evidence.md).
- **A tool or a coding agent reads through the REST API or the command line client,** with a key from a private file that is never printed. Deleting through a tool stays disabled.
- **What Phoenix shows is what was sent.** A step that is missing was dropped or never sent; find out which before you conclude that it did not happen.

## The service

- **The network is the boundary,** as the requirements of the [Phoenix of this project](../../project/PROJECT.md#stacks) state it. The setting that lists allowed model providers governs the playground and is not relied on as protection.
- **The image is pinned by digest.** The client libraries have version numbers of their own: use versions that the documentation names as compatible with the server that runs.
- **An upgrade is a change of the kind Dependencies.** Read the release notes of every version in between for a migration that stops ingestion and for changed interfaces. It is proven by sending a span and reading it back, and by one recorded experiment where experiments are in use.
- **The retention setting of the environment is read when the database is first created.** On an existing database, change the policy in the settings and check it there.
