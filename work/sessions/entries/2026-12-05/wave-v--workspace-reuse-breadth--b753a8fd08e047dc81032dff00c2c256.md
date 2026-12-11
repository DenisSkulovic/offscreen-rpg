# Wave V | Recovery discriminators stopped; workspace-reuse breadth probes (2026-12-05, Claude Code)

## Owner direction

The owner gave two directions, both relayed through ChatGPT.

**First direction:** run the replay-divergence and stale-worker discriminators.

**Then the priority changed:**

- Stop the recovery work.
- Preserve its evidence and leave it unresolved.
- Run broad, shallow executable probes:
  - selective Mastra reuse with the direct AI SDK;
  - a filesystem-first desk;
  - Git collection versioning;
  - a capability and package map.

Constraints: no production changes, adoption, ratification, paid calls, commit or push.

## Recovery discriminators (stopped, unresolved)

The record is `…/specimens/mastra-reuse/integrated/recovery-discriminators/README.md`.

**Baseline results:**

- Replay divergence is real on every variant:
  - a changed document produced a decision applied to bytes the model never saw, which was then published;
  - a changed request led to recorded responses being reused, and the mission published;
  - a reused tool-call id led to the wrong write being replayed.
- Stale worker: S1 passed by coincidence. S2 is inconclusive because of a harness defect.

**Correction attempt** (fingerprint, intent hash, epoch fence), kept as `attempt.patch`:

- It fixed V1 and V2.
- Its naive fingerprint broke legitimate replay (Mastra and AI SDK requests are not byte-stable), so 9 of 42 failed.

**State:** the receipted 45/45 code was restored unchanged. Only this experiment's processes were terminated.

## Workspace reuse (5/5 PASS, fresh isolated install)

The record is `…/specimens/mastra-reuse/workspace-reuse/RESULTS.md`. It holds the receipt and the observed model-visible text.

**E1:**

- Mastra's `Workspace`, `LocalFilesystem` mounts, `createWorkspaceTools`, skills discovery and loading, and `formatSkillsCatalog` run under AI SDK `generateText` with **no Mastra Agent**. The adapter is 38 lines.
- Exercised: list, bounded read, grep, unique edit with read-before-write, create, rename (`apply_patch` move), delete, read-only refusal, path escape, scratch, BM25 search, and skill catalog/load/resource.
- Defects:
  - the absolute host path leaks into the `write_file` result;
  - `read_file` headers are mount-relative;
  - BM25 hits are mislabelled.

**E2/E3:**

- The setup is 83 lines: Git worktree desks, Git commit editions, and SQLite pointers with a compare-and-swap.
- Demonstrated with Mastra's tools:
  - a durable private draft across processes;
  - a `git status` change list;
  - scratch outside the worktree;
  - publication of selected paths only;
  - discard;
  - atomic publication with SIGKILL between commit and pointer;
  - base conflict;
  - frozen adoption that survives a forced upstream rewrite plus `gc --prune=now`;
  - historical reads and removal that is not erasure;
  - a 2.6 MB document.
- **Git rename detection failed both identity cases.** A different document created at the old path was reported as a _modification_. Identity must be a front-matter id with validation at publication (NOT RUN).
- Storage: a 34 KB pack against 11.6 MB of full snapshots.

**E4:** both credible compositions remove the same three proposed packages:

- WSP-D01 Workspace;
- the Document Workbench;
- most of LIB-D01's storage model.

The compositions are Git plus filesystem plus SQL pointers, or SQL-only as in the integrated specimen. They differ on multi-host durability, which is the decisive open question.

## Decision state

- **Proposed (agent; owner decision required):** commission a focused comparison of Git-on-volume and SQL-only desk storage on multi-host operation. Keep Mastra workspace tools and skills as the adopted tool layer, subject to fixing the path leak.
- **Not adopted:** nothing is adopted.
- **Still open:** the recovery findings remain open with their owner record.

**Nothing is committed.**
