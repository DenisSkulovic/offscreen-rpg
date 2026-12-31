# Lint | the form of TypeScript held by a tool

**Owns:** which linter holds which rules, and what to do with its messages. **Does not own:** the rules themselves, or the structure gate ([code quality](../../rules/code-quality.md#structure-gate)).

## Lint

**What a tool can judge, lint refuses; a written rule alone is not enough.** An agent reads a rule once and drifts from it, while a refusal comes at the moment of the mistake.

- **Lint each file as you finish it:** the [lint of one file](../../project/PROJECT.md#commands), from the root of the repository. It takes about two seconds and lays out the SQL for you. The commit hook lints every staged file.
- **Read the message and do what it says.** It names what is wrong, what to write instead and the rule that says why. Change the design it points at, not the spelling that trips it: a swallowed error does not become right when it is caught more narrowly.
- **When a message is wrong, the rule is corrected** in a tooling issue, with the case it misjudged as its test. The code is not bent and the rule is not disabled around it.
- **The rules of form cannot be disabled,** and no comment configures a rule. A project default may be disabled on one line with its reason, as `eslint-disable-next-line`. A comment in Oxlint's own spelling, or with a rule under another name than the configuration's, is refused, so that one search finds every exception. No folder has a lint configuration or an ignore file of its own.
- **`oxlint.server.config.ts` holds the form of server code:** [TypeScript](typescript.md), [SQL](../postgres/sql.md) and [the form of a test file](../../rules/testing.md#the-form-of-a-test-file). Its `CONVERTED` list names the units that have the whole form. Converting a unit adds its line, and no line is ever removed.
- **A mistake found twice in review becomes a lint rule** when a tool can see it: a message that instructs, one case it refuses and one it accepts.
