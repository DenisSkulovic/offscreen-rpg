# DEV-LIVE-01 | Configurable live and scripted story runtime

**State: SOURCE JOINED — ACCEPTANCE PENDING.** Compact direct Change. No Design or packet-readiness review. Owner directed join to `main` on 2026-12-08. Independent focused review was not performed. Not qualified.

## Authority

Owner commission 2026-12-08 against integration target `main`. Planner-inspected baseline `5c1b1a090343cbe3ff39435a17b0abd9ba23ebe6`.

## Baseline and custody

| Item               | Value                                                                                  |
| ------------------ | -------------------------------------------------------------------------------------- |
| Branch             | `change/dev-live-01-configurable-runtime` (tip `2cb373ef8`, join prep `6b1495a9d`)     |
| Worktree           | `/home/dskul/projects/offscreen-rpg-dev-live-01` (retired after join)                  |
| Integration target | `main`, owner-directed squash                                                          |
| Joined revision    | `main` `6afc974854fa4383cd43f3b7976275a2a0a0cda3` (squash, owner direction 2026-12-08) |

## Scope

Remove the development launcher's hardcoded scripted model configuration. Support deliberately selected live and scripted story runtime using the existing private role-file mechanism. No real provider spending or financial activation.

## Proof (pre-join)

`node --test infra/development/config.test.mjs infra/development/launcher.test.mjs` PASS; `bash -n scripts/dev-actions.sh` PASS; prettier on changed files PASS. Full repository qualification NOT RUN.

## Exclusions

Usage schemas, lane eligibility, Entitlements, Admin, Story Play admissions, Models transport packages, provider pricing, SDK dependencies and financial policy unchanged.
