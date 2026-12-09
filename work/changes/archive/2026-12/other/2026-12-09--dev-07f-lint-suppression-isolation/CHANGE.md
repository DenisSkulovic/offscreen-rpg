# DEV-07F lint suppression isolation

**Status:** Done at source scope; squash join `4a70dc816` on owner instruction (H01 correction joined without a separate confirmation pass). Candidate `3913317e6` ACCEPTED with correction H01 (protect the new boundary through the control authority); corrected here. 

## What changed

- ESLint loads `eslint-suppressions.json` from the working directory whatever config is chosen, so `lint`, `lint:typed` and `lint:web` inherited the structure gate's baseline and exited 2 ("suppressions left that do not occur anymore") on partial globs.
- New empty `eslint.code-suppressions.json` (`{}`); `lint`, `lint:typed` and `lint:web` pass `--suppressions-location eslint.code-suppressions.json`. Globs, config and warning limits unchanged. `eslint-suppressions.json` is byte-identical to main.
- **H01:** the file joins `CONTROL_FILES`; `settings()` now compares the `check:structure`, `lint`, `lint:typed` and `lint:web` scripts (diagnostics and the authorized-changes line name them). The reviewed-revision authorization, suppression-growth check and pre-`--prune` refusal are unchanged. `code-quality.md` names the file and commands and describes the two suppression domains.
- Tests (existing `check-structure.test.mjs`, existing fixture): unauthorized change to the empty file is refused before `--prune` writes; changing each of the three lint scripts is refused; unrelated scripts still allowed; the squash-join authorization tests pass unchanged.

## Evidence

- Fresh worktree, CI-form forced build 19/19. `pnpm lint:typed` and `pnpm lint:web` exit 0 with no extra arguments. `node --test scripts/repo-tools/check-structure.test.mjs` 6/6.
- `pnpm check:structure` without authorization refuses the control changes (file, gate script, lint scripts); with `--allow-control-change <reviewed revision>` it passes against main `bd15b053c` with the 627-violation baseline unchanged.
- Retained from candidate review: `pnpm lint` exits 1 on 80 errors and 2 warnings (inherited, mostly `work/designs/**`, no suppression diagnostics); a throwaway fixture showed an ordinary error stays visible under the empty file and a new structural violation under the default baseline stays blocking.
- Not run: remote CI, browser.

## Footprint (vs main)

`check-structure.mjs` 251 to 254 lines, `check-structure.test.mjs` 133 to 156, `package.json` 3 script lines, new 1-line JSON file, `code-quality.md` one paragraph edited in place. No workflow, hook, dependency, threshold or Knip change.
