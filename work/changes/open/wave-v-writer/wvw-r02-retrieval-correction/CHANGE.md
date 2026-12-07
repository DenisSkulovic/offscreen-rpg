# WVW-R02 | Retrieval correction

**State: COMMISSIONED, IN CONSTRUCTION.** Compact corrective Change in the [Wave V writer group](../README.md).

## Commission and custody

| Item | Value |
| --- | --- |
| Commission | The central supervisor commissioned WVW-R02 on 2026-12-07 (construction commission update, relayed to the implementing agent in its session). Remaining tasks follow their dependencies and review boundaries without further routine owner approval. |
| Baseline | `main` `13ac46a228ccad2208673a97d8afa011695eaf38`. |
| Branch | `change/wvw-r02-retrieval-correction`, worktree `offscreen-rpg-wvw-r02`. |
| Integration target | `implementation/domain-wave-v`. At branch creation it is `2fb3d4ee54c8cbe510e7a0c19863e8caff384977`, an ancestor of the baseline and 145 commits behind it; refresh it from `main` before the join. |
| Acceptance owner | Wave V acceptance lead. |
| Not authorized | Joins and pushes are not part of the T01 assignment. No native database startup or full codec benchmark in it. |

## Scope

Correct the identified defects of Wave V retrieval:

- retrieval correctness;
- authority;
- effect settlement;
- observation;
- reconciliation of the A04 codec saturation candidate;
- focused corrective qualification.

Out of scope: a general retrieval rewrite, schema or storage format changes, new dependencies. The historical WVW-07, WVW-08 and WVW-09 records and receipts stay as they are.

Contract: [WVW-07 "Read fence"](../../../archive/2026-12/other/2026-12-06--wvw-07-story-play-working/CHANGE.md).

## Tasks

| Task | Outcome | State |
| --- | --- | --- |
| T01 | Ranked search reads authority checks, working-set check, masked ids, base search and working ranking from one `REPEATABLE READ` snapshot | Assigned |
| Later | Final locking effect settlement, observation defects, A04 reconciliation, corrective qualification | Not yet assigned |

## Inputs held

A04 (with the A03 codec admission correction) is an unintegrated candidate patch, sha256 `32ee3f7188365a568fcaecd7de4bed8ab6c55e330ef9b7b0d52575a3113002b4`. It is reconciled by a later task and is not integrated on its own.

## Proof

| Proof | State |
| --- | --- |
| Affected builds, typechecks and unit tests | Per task |
| Native PostgreSQL concurrency cases | NOT RUN |
| Corrective qualification | NOT RUN |
