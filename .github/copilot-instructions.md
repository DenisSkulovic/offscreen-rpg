# Offscreen RPG instructions

Read the root `AGENTS.md` first. It is the project's only always-loaded instruction file: it states the goal, the construction rules, who decides what, the safety limits and which file to load for each task. Load only the task-relevant files it routes to, such as `.agents/rules/code-quality.md` and `.agents/rules/verification.md` for implementation.

Product and technical docs define intended behavior; code and tests show what is built. Before handing off any code change, run `pnpm check:structure` and fix what it reports in the code; never edit the quality configuration, suppression baseline, Knip settings or gate scripts to make it pass. Preserve game and mechanical authority and safe retry and transaction boundaries. Never turn on live AI providers for CI or tests. Avoid unrelated cleanup and duplicate documentation.
