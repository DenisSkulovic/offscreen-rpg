# tools/ci-scope requirements

- **ID prefix:** `CIS`
- **Kind:** tool
- **Owns:** the command that decides which test jobs a run of CI needs.
- **Does not own:** which files reach which suite, and the jobs themselves ([engineering environment](../../docs/system/engineering-environment.md#what-ci-runs)), and the inputs of a suite (the `turbo.json` files).

## Purpose

Every test job of CI waits for this command, which compares a pull request with its base and names the jobs that have something to test.
It is a unit of its own so that its job installs only its two dependencies.
Consumers: the job `Which tests the change can reach`, and the checks that compare the workflows and the table of CI with it.

## Promises

- **CIS-P1** **No test that could fail is left out.** Whatever the command cannot tell, it answers with every suite.
  For: [what CI runs](../../docs/system/engineering-environment.md#what-ci-runs).
- **CIS-P2** **No suite runs for nothing.** A suite whose result cannot differ from the base's is left out.
  For: [what CI runs](../../docs/system/engineering-environment.md#what-ci-runs).
- **CIS-P3** **The answer comes at once.** The jobs that wait for it start seconds after the run began.
  For: [bounds](../../docs/system/engineering-environment.md#bounds).

## Interface

### Offers

| Name                        | Kind    | Statements     |
| --------------------------- | ------- | -------------- |
| `node src/cli.ts [--all]`   | command | CIS-1 to CIS-9 |
| `@offscreen/ci-scope/rules` | module  | CIS-2, CIS-4   |

### Errors

| Error                       | Means                                | What changed | Statements |
| --------------------------- | ------------------------------------ | ------------ | ---------- |
| `no CI job runs <suite>`    | A new suite was given no job         | Nothing      | CIS-4      |
| The failure of Turbo or Git | The checked-out revision is not read | Nothing      | CIS-3      |

### Configuration

None: the command has one argument.

## Required behavior

- **CIS-1** A suite is reached when its hash of inputs differs from the base's, or when the base does not have it.
  Any other suite is left out. (for CIS-P1, CIS-P2)
- **CIS-2** Every suite is reached with `--all`, and when the pull request changes what decides this: the workflows, the actions, `turbo.json` or this command.
  A file that was moved away counts as changed.
  The base is not read then. (for CIS-P1)
- **CIS-3** When the base cannot be read or compared, every suite is reached and the reason is printed.
  When the checked-out revision cannot be read, the command fails. (for CIS-P1)
- **CIS-4** Each reached suite belongs to exactly one job, and a suite without a job fails the command. (for CIS-P1)
- **CIS-5** A job that has no reached suite is answered with nothing to do. (for CIS-P2)
- **CIS-6** The standard output holds one line for each output of the job, `<name>=<JSON>`, and nothing else. (for CIS-P1)
- **CIS-9** What a person reads, the suites that are reached and why the base could not be compared, goes to the standard error. (inspection) (for CIS-P1)
- **CIS-7** The command needs no program and no package but Git, Node and its own dependencies.
  It starts Turbo directly, because through `pnpm` a base with another manifest is installed again first. (inspection) (for CIS-P3)
- **CIS-8** Turbo is only asked for its plan, so no task runs. (inspection) (for CIS-P3)

## Services

One service ([what this section is](../../.agents/rules/service-structure.md#the-service-list)). CIS-6 and CIS-9 hold for the command as a whole.

| Service        | Responsible for                                                | Statements                   | May call | Not its job                                 |
| -------------- | -------------------------------------------------------------- | ---------------------------- | -------- | ------------------------------------------- |
| `ScopeService` | Compares the checked-out revision with its base and names jobs | CIS-1 to CIS-5, CIS-7, CIS-8 | none     | What a suite reads (the `turbo.json` files) |

## Files

Paths are relative to `src/` ([what this section is](../../.agents/rules/service-structure.md#the-file-list)).

| Folder | Holds                               | May import from |
| ------ | ----------------------------------- | --------------- |
| `./`   | The command, its service and wiring | none            |

| File                   | Its job                                                                                   | Must not hold                               |
| ---------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------- |
| `cli.ts`               | The process entry: hands the argument to the service and prints the answer (CIS-6, CIS-9) | A decision (`scope.service.ts`)             |
| `scope.module.ts`      | Creates the service with its clients                                                      | The order of its steps (`scope.service.ts`) |
| `scope.service.ts`     | `ScopeService`: reads the revision and its base, and falls back to every suite            | Which job a suite has (`scope.rules.ts`)    |
| `scope.rules.ts`       | The suites and their jobs, what is reached, and which files decide it                     | Starting a program (`turbo.client.ts`)      |
| `turbo-plan.schema.ts` | The part of Turbo's plan that is read                                                     | Which tasks are suites (`scope.rules.ts`)   |
| `turbo.client.ts`      | Asks Turbo for its plan (CIS-7, CIS-8)                                                    | Reading Git (`git.client.ts`)               |
| `git.client.ts`        | Names the changed files, and checks out the base                                          | Judging a file (`scope.rules.ts`)           |

## Owned data

None: the command stores nothing.

## Invariants

None: the statements above hold for every run.

## Bounds

| Policy value | Value                                                                | Serves |
| ------------ | -------------------------------------------------------------------- | ------ |
| `MAX_OUTPUT` | 256 MiB of Turbo's plan, in [`turbo.client.ts`](src/turbo.client.ts) | CIS-3  |

## Best effort

None: the command answers, or it fails.

## Concerns

| Concern                   | Answer                                                                           |
| ------------------------- | -------------------------------------------------------------------------------- |
| Authorization             | None: it reads the checkout of its own job and changes nothing outside it.       |
| Untrusted input           | CIS-2, CIS-3: a pull request can change this command, and then every suite runs. |
| Secrets and personal data | None: the job has no secret.                                                     |
| Concurrent calls          | None: each job has a checkout of its own.                                        |
| Repetition and retry      | None: the same checkout gives the same answer.                                   |
| A dependency fails        | CIS-3                                                                            |
| Atomicity                 | None: nothing is written.                                                        |
| Retention and erasure     | None: nothing is stored.                                                         |
| Telemetry                 | None: the log of the job holds what it printed.                                  |
| Paid or external calls    | None: only Git and Turbo are started, on the checkout.                           |

## Not required

- Putting the checkout back after the base was read: the job ends with this command.

## Open questions

None: every statement above has its reason.
