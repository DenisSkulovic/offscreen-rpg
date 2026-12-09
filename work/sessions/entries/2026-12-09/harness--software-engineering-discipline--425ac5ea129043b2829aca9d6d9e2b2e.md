# Harness | Software engineering discipline for coding agents (ENG-01)

2026-12-09, evening (Europe/Vilnius). Claude Code session. Historical record, not a further commission.

## Owner input

- The owner concluded that the project had been "developing, not engineering": engineering means defining requirements, then building the system that satisfies all of them minimally and elegantly. Requirements-first design is already recorded (AEH-D03); the owner asked what else is done sloppily.
- Motivation: the owner is returning to the software engineering job market and wants this repository to be, and to be presentable as, a showcase of engineering method, not of generated volume. The project is stuck making the POC work and "drowning in vibecode".
- The owner wants coding agents to be expert software engineers who follow engineering procedure, speak and argue like engineers, and **catch the owner drifting or being vague**. "Contain and control the vibecode generator."
- The owner pasted a ChatGPT conversation proposing: systems thinking, verification versus validation, engineering economics, complexity management including procedural complexity ("vibureaucracy"), empirical engineering, small batches and WIP limits, lifecycle thinking, a binding professional-conduct section in `AGENTS.md`, five new knowledge manuscripts, recognition-router triggers, scenario-lab professional judgment exercises with negative controls, and a later competency assessment of agent configurations. The owner directed Claude Code to "take this over and implement in the repository".

## What was done and why it differs from the proposal

- **Agreed and built:** binding `## Engineering conduct` in `AGENTS.md`; one new manual `.agents/knowledge/software-engineering.md`; three recognition rows and one domain-index row in `.agents/knowledge/README.md`; scenarios N–Q, a journey seam added to Scenario I, a negative control and a critical-failure scoring rule in `.agents/knowledge/scenario-lab.md`.
- **One manual instead of five (implementer decision, open to owner reversal):** the five proposed files (foundations, systems engineering, professional practice, delivery, evolution) share one trigger, any consequential engineering judgment. The library's growth rule rejects overlapping packs, and requirements, evolution and retirement rules already have owners in `.agents/rules/`. The manual links to those owners instead of restating them.
- **Not done:** the 100-point competency rubric and comparative model trials. They need real agent runs, which cost money and time and have no baseline yet; the scenario lab now holds the exercises they would use. No new skill, role, review stage, tooling or measurement dashboard (the manual's §9 says to measure from Git history first). `.agents/HARNESS.md` and `pack-standard.md` unchanged: their activation text already covers on-demand knowledge loading.

## Evidence

Remark link validation (including anchors) PASS on the four changed files; orphan-docs PASS (90 reachable, 0 orphaned); Prettier applied. `pnpm check:structure` PASS against `origin/main` `40b56d87a` (after a frozen-lockfile install in the worktree). Fresh-session client loading and any measurement of improved agent judgment NOT RUN.

## Independent review

One independent review of `73c5b6c82`: one High, no Critical. H1: the first draft's "finish before you start" and "two at a time" contradicted the binding coordination rules (parallel dispatch by default; no sprint-size cap). Corrected by making the guidance apply when proposing or commissioning work and deferring in-batch dispatch to the coordination rule; the invented number was removed. Also applied: owner authority referenced, not restated (M1); guarantee-violation scoring made consistent with owner authority over guarantees (M2); owner check before removing untraceable behavior (M3); AGENTS.md conduct cut to three new bullets (M4); manual examples replaced so they do not leak scenario answers (M5); Scenario R merged into I; counterexamples marked illustrative.

**Owner decisions after review (Agreed):** no fixed numerical WIP limit; parallel-by-default execution of commissioned independent work is preserved; admission of new work is judged dynamically from observed bottlenecks (review, owner decisions, integration, machine resources, dependencies); no new governance mechanism, reporting procedure or serialization rule. One manual is accepted provided coverage is substantive. Conduct must hold in every role and conversation, include proactive challenge of the owner's vague requirements, wrong assumptions, premature solutions, unnecessary complexity, unsafe shortcuts and disproportionate effort, and agents must challenge their own proposals, without becoming obstructive. Publish ENG-01 to its own branch, do not join `main`; ChatGPT performs a focused confirmation. Do not reopen settled decisions or start a broad review campaign; return to product engineering afterwards. Change packet: `work/changes/archive/2026-12/other/2026-12-09--eng-01-software-engineering-discipline/CHANGE.md`.

## Next

- ChatGPT focused confirmation ACCEPT of `d3e8b35bc` (no Critical or High); M01–M03 applied; owner authorized the join to `main`. Packet archived.
- Validate the harness the way the manual says to: run a few scenario-lab owner exercises (N–Q and the negative control) in fresh Claude Code and Cursor sessions, and watch real Changes for rework and owner corrections. Expand or cut the manual from what is observed, not from theory.
