# @offscreen/ci-scope

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Decides which test jobs a run of CI needs. [What CI runs](../../docs/system/engineering-environment.md#what-ci-runs) says what the answer must be for every file.

In a checkout of a pull request's merge commit, with its first parent:

```bash
node tools/ci-scope/src/cli.ts          # compares with the first parent, and leaves it checked out
node tools/ci-scope/src/cli.ts --all    # every suite
```

It runs without a build. The first line, on the standard error, names the suites; the others are the outputs of the job.
