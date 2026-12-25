# Lint as the way to keep coding agents to the rules

Studied 2026-12-25. FACT is what a source says or a command printed; JUDGMENT is ours.

## What the sources say

- FACT: OpenAI's Codex team enforces the direction of dependencies, logging, names of types and file size by its own lint rules, and writes "the error messages to inject remediation instructions into agent context". Inside those boundaries the agent is free. No measurement of the effect is given. ([OpenAI](https://openai.com/index/harness-engineering/))
- FACT: Böckeler calls messages with a correction "a positive kind of prompt injection". Rules given beforehand and checks given afterwards need each other: with checks alone the agent repeats its mistakes, with rules alone nobody learns whether they work. Neither reliably finds a misread instruction or an overbuilt design. ([martinfowler.com](https://www.martinfowler.com/articles/harness-engineering.html))
- FACT: A study of agents that clear lint warnings found that a passing check often hides the bug. Of 231 traps silenced but not fixed, 143 narrowed the `except` to the one error that had to rise. Exception rules of the linter still accepted 50% of wrong repairs. Real-bug warnings were rarely suppressed (at most 1.2%); false alarms were suppressed in 22.5 to 62.5% of cases. ([arXiv 2612.02421](https://arxiv.org/html/2612.02421v2))
- FACT: ESLint's default output prints line, message and rule name; its example shows neither the rule's page nor its suggestions. ([ESLint formatters](https://eslint.org/docs/latest/use/formatters/))
- FACT: Claude Code can run a command after each edit and show its output to the agent, subagents included. An edit made through the shell does not match an `Edit|Write` hook. ([hooks](https://code.claude.com/docs/en/hooks))
- A widely copied article claims 45% to 5% fewer violations from instructive messages. It gives no method or data, so it counts for nothing here. ([source](https://understandingdata.com/posts/custom-eslint-rules-determinism/))

## What we take

JUDGMENT, each from the facts above:

1. **The message is the instruction.** It says what is wrong, what to write and which rule explains it. A link in the rule's metadata is never seen.
2. **Errors only, no warnings.** Already so.
3. **No false alarms.** They are what teaches an agent to disable rules. Each rule has a case it accepts, and a wrong message is corrected in the rule.
4. **The rules of form cannot be disabled in a file.**
5. **Lint does not prove an error is handled well.** That stays with the specification tests and the review.
6. **Automatic correction where it is safe,** so the agent spends nothing on layout.

7. **Rules against plain mistakes hold in every server unit at once,** because they found nothing to correct: a delete or update without `where`, a `fetch` without a deadline, a regular expression that can hang, copied branches, dead stores, misused promises and collections.

## What the rules find today

Measured 2026-12-25 with every server unit treated as converted: 9,430 departures in 22 units, 2,882 of them corrected by `--fix`. The most frequent are arrow functions at the top of a file, members without `readonly`, SQL keywords in lowercase, `type` inside braces, loops in cases and `node:assert` in unit specs. Linting all server code took 79 seconds in two lanes.

## What the review corrected

The first version refused good code: `uuid[]`, words inside an SQL comment, a nullable column in what `find…` answers, a callback inside a `catch`, a case that shows that nothing is thrown. A comment `/* eslint rule: off */` also passed the ban on disabling. Each is now a case. The formatter no longer decides upper and lower case, because it writes `uuid[]` as `UUID[]`; a rule of our own does, and corrects it.

## What we leave

- **A hook after every edit.** Measured: 2.3 s for a file of Cache, 4.2 s and 1.2 GB for one of Story Play. It would run on half-finished files and on tests that must fail first, for one client of five, and miss edits made through the shell. The commit hook already checks every file for every client.
- **Oxlint in place of ESLint.** Faster, with 59 of typescript-eslint's 61 type-aware rules ([Oxc](https://oxc.rs/blog/2026-07-22-type-aware-linting-stable)). Our rules of form are selectors and plugins of ESLint. Not measured here.
- **More plugins.** Temporal: the sandbox and our dependency rule already hold it, and the plugin has 4 stars. Drizzle: its last release is of 2023, and two selectors do the same. Promise: typescript-eslint covers the bugs. Security: 112 hits, none a defect. Nest: its rules expect decorators we do not use. Regular expressions: `sonarjs/slow-regex` covers the hang. Alphabetical order (perfectionist): 3,001 changes and no defect.
