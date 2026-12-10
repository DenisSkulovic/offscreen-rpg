# MONO-D01-08 | Task queue

- **Base:** `586d07efc8428a6e0b58a1b0799eb0fd2e11bc00`. Recheck the target, `affected-check` and `turbo.json`, and the Turbo version before T01. `test:fast` is already gone and `globalDependencies` is `[".node-version"]`.
- **State:** Done at source scope, 2026-12-07, including the owner-approved correction of the global inputs ([CHANGE](ISSUE.md)). T01–T03 are not to be redispatched.
- **Contract:** [CHANGE](ISSUE.md); case table in [SOURCE-MAP](SOURCE-MAP.md#parity-cases-design-64).
- **Order:** T01 → T02 → T03 → T04 → T05, serial, one coordinator. The retired tool is not deleted before T05.

**Common rules:** linked Change worktree; experiments only in disposable clones (`git clone --local --no-hardlinks <worktree> "$tmp"`; invoke the worktree's `node_modules/.bin/turbo` by absolute path with `cwd` the clone; no install in the clone); no dependency or lock edit in the real tree; proof IDs refer to [PROOF](VERIFICATION.md); stop when an anchor differs.

## T01 | Oracle capture | DONE
DEPTH=PATCH (no writes)

**Requires:** D01-06 joined.

**Steps:** for each case A1–A14, set up the change in a fresh clone, commit it where the case is committed, and record the retired tool's JSON plan (`node scripts/repo-tools/affected-check.mjs --base <sha> --head <sha>`; dirty cases run without a commit). Keep the plans in the receipt.

**Stop:** the tool's plan differs from the SOURCE-MAP oracle column in a way that changes a native requirement (report; the oracle, not the design table, is the parity target).

**Receipt:** oracle table.

## T02 | Native observation | DONE
DEPTH=PATCH (no writes)

**Requires:** T01.

**Steps:** per case, `TURBO_SCM_BASE=<sha> TURBO_SCM_HEAD=<sha> turbo run build typecheck test --affected --dry=json` (and `turbo ls --affected`); dirty cases without refs. Record exit code, selected packages and tasks, placeholders ignored, and the class (equal, exceeds, narrower, empty) against T01.

**Stop:** none; T03 resolves.

**Receipt:** native table beside the oracle table.

## T03 | Global inputs | DONE
DEPTH=PATCH

**Requires:** T02.

**May write:** `turbo.json` (`globalDependencies` only).

**Outcome:** the six toolchain inputs listed in [CHANGE](ISSUE.md); path classes of the retired tool are not reproduced (owner decision 2026-12-07).

**Test:** P1 final-configuration matrix; the task inventory and definitions are unchanged.

**Stop:** a removed input is read by a cached task across workspace boundaries and is not otherwise hashed.

**Receipt:** [PROOF](VERIFICATION.md#final-configuration).

## T04 | Instructions | DONE
DEPTH=PATCH (DOCUMENT)

**Requires:** T03.

**May write:** `ENGINEERING.md` (L95–102 region), `docs/technical/platform/deployment-and-compatibility.md` (L55), `scripts/repo-tools/README.md` (L33), `.agents/rules/architecture-boundaries.md` (L111, only the `affected-check.mjs` clause, and only if present).

**Steps:** rewrite in place: native commands (`turbo run <tasks> --affected` with `TURBO_SCM_BASE`/`TURBO_SCM_HEAD`, `--dry=json`, `turbo ls --affected`), the global-input list as implemented, the behavior for missing and shallow refs, the cases where a plan is incomplete or empty, and that an empty plan is not acceptance evidence. State no tool that no longer exists. Delete the L33 receipt.

**Test:** P3 greps.

**Stop:** an instruction would describe behavior that T03 did not observe.

**Receipt:** diff; grep output.

## T05 | Retirement | DONE
DEPTH=PATCH

**Requires:** T04.

**May write:** delete `scripts/repo-tools/affected-check.mjs` and `scripts/repo-tools/affected-check.test.mjs`; root `package.json` (`scripts`: remove `repo:affected`); `scripts/repo-tools/root-command-surface.test.mjs` (`FORBIDDEN_ROOT_KEYS`).

**Steps:** delete the two files, remove the script, forbid the key.

**Test:** P2, P3.

**Negative:** `pnpm repo:affected` fails as a missing script; A10 and A11 select everything natively.

**Stop:** any import or caller of `affected-check` remains; `root-command-surface.test.mjs` fails.

**Receipt:** diff; P2/P3.
