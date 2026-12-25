# RS-04 | A release does not cut the live streams of its readers

**Type:** Bug
**State:** In progress
**Blocked:** no
**Parent:** [Repository standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/rs-standard`
**Selected by:** owner, 2026-12-25, with the epic

## Outcome

When an API process stops, every open live stream ends in the normal way, so the browser reconnects to the next process at once. Before, a process with one reader waited its whole drain bound and then cut the connection.

## Requirements

- **Kind of change:** maintenance (corrective). API-65 already requires that a drain ends open streams; its tests did not hold an open stream.
- **Open questions:** none.

## Scope

- **In scope:** every `@Sse` route of the API, through one interceptor.
- **Out of scope:** a reader that has stopped reading with a full buffer; it can still hold the drain until its bound.
- **Investigated source:** the [study of overlooked topics](../evidence/overlooked-backend-topics.md).
- **Removed or replaced:** nothing.

## Specification impact

| Specification | Disposition | Evidence or decision                        |
| ------------- | ----------- | ------------------------------------------- |
| Product       | Unchanged   | No behavior changes                         |
| System        | Unchanged   | No guarantee changes                        |
| Component     | Changed     | The file list of the API names the new file |
| Related pages | Unchanged   | None describes the drain                    |

## Plan

The file's row, the failing cases on a real socket, then the interceptor.

## Verification plan

- **Acceptance criteria:** with a stream open, the drain reports `drained` and not `forced`, and the stream ends without an error.
- **Checks:** the drain's unit and integration tests, the API's unit tests.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 60             | 0                | 57           | 1              |
| Tests         | 150            | 0                | 197          | 2              |
| Documentation | 1              | 0                | 1            | 0              |

## Progress

Built. It lands with the epic's first landing.

## Verification record

| Check                                                    | Result                           |
| -------------------------------------------------------- | -------------------------------- |
| Four cases on a real socket, without the interceptor     | FAIL: the drain answers `forced` |
| The drain's integration file and its neighbours, with it | PASS, 16 cases                   |
| API unit tests                                           | PASS, 315 cases                  |
| A browser that reconnects, and the running stack         | NOT RUN                          |
