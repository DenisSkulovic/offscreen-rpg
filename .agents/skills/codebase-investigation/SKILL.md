---
name: codebase-investigation
description: 'Use when you must trace how an existing runtime path works, find the cause of a defect, or check whether a refactor is feasible, before writing a proposal or a fix. Read-only by default. Not for judging a proposed design (design-review).'
---

# Bounded codebase investigation

Use for architecture investigation, debugging, finding the authoritative owner, risky change feasibility, or explaining why live behavior differs from the spec. **Do not implement or rewrite product docs during investigation** unless separately requested.

1. Write the **specific question** and expected product/technical contract in one or two sentences. Select one route from the [documents](../../project/PROJECT.md#places) and one relevant package README.
2. Search filenames, symbols and heading anchors before reading big files. Trace the entry point to authoritative operation, persistence/side effect, public result and at least one critical rejection/retry path. Read only needed sections/callers. Source-map facts with path and symbol or line.
3. Separate **intended**, **observed in code**, **tested/fixture**, **live evidence**, and **unknown**. Avoid treating snapshots, diagrams or a saved model response as proof of runtime publication.
4. For a bug or a surprising result, look up the actual run first ([runtime evidence](../../rules/runtime-evidence.md)): its records, trace and workflow history. Then rank plausible causes by how well they explain the _whole trace_; identify the next discriminating inspection or test. For an architecture decision, give 2-3 real alternatives, with consequences and the simplest one that meets scope.
5. Return a **compact investigation report** for the designer or developer:
   - question and bottom-line finding;
   - 3-8 authoritative file/symbol anchors;
   - exact invariant/contract and discrepancy;
   - risks, genuine unknowns and one proposed next experiment or issue.

Avoid pasted full files, generic architecture sermons, duplicate documentation or invasive test setup just to investigate. If a key source is unreadable/truncated, report it rather than bluff. Provider calls and database mutations require independent explicit authorization.
