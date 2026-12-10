# INFRA-E2-B1b | task queue

Base SHA: `3a23a33037b8d5906a6ca857305ff316bca10c31`; latest: must recheck.
Change state: planned, not commissioned.
Contract owners: [CHANGE](ISSUE.md), [PROOF](VERIFICATION.md).
Shared path lock: B1a (`offscreen.mjs`, `infra/README.md`); MONO (`CAPABILITIES.md`).
Tasks: T01 → T02; selected task: none.

Run the CHANGE closure search first. Record the PROOF baseline. Never run a real `down`, `bash`, `kubectl` or `kind`. Commit per task.

## T01 | Reject up/reset before any effect; delete activation code | PLANNER-READY

DEPTH=PATCH.

May write:
- `scripts/repo-tools/stack.mjs`, `scripts/repo-tools/stack-lifecycle.mjs`;
- delete `scripts/repo-tools/stack-dashboard.mjs` and `scripts/repo-tools/stack-dashboard.test.mjs`;
- `infra/environments/release/owned-app-resources.json`;
- `scripts/repo-tools/{stack-lifecycle,stack-run,stack-operation}.test.mjs`.

Anchors: CHANGE source-map rows 1–5.

Steps:
1. `runStackCliArgv`: the first statement rejects `argv[0] === 'up' || argv[0] === 'reset'`. It prints `Refusing stack <verb>: the legacy release stack is retired; use docs/runbooks/deployment-testing.md.` and returns `{ exitCode: 2 }`, before the down re-exec, probes, runner and tracker.
   - Change the L337 branch to `command === 'down'`, keeping its `collectProbes` → `runTrackedEntrypoint('stack.down', …)` order and body. Its observation becomes the absent-cluster literal.
   - Usage: `Usage: stack.mjs status|down`.
2. Delete `readWarmStackObservation` (L105–149), the dashboard import (L11), the `up` emit (L26) and the `planned` branch (L264–283). Change `runner(argv, { planned: true })` to `runner(argv)`.
   - The script block (L386–394) becomes `process.exitCode = (await runStackCliArgv(process.argv.slice(2))).exitCode;`.
   - Remove the imports that become unused.
3. `buildStackPlan`: `if (input.command !== 'down')` returns `{ ok: false, exitCode: 2, commands: [], … }` before `loadOwnedResources`.
   - Keep the existing message for up/reset. Any other command gets `Unknown stack lifecycle command`.
   - Delete the up and reset bodies, `mismatchedImportRoots`, the `EXPECTED_IMPORT_ROOTS` and `execPath` imports if unused, and the `requireHelm` argument.
   - Narrow the `StackLifecycleCommand` typedef to `'down'`.
4. Delete the four keys from the JSON. Keep `preserveNamespaces` and `downAllowlist`.
5. Tests:
   - `stack-lifecycle.test.mjs`:
     - L69: up and reset now exit 2 before preflight; down still refused on foreign probes.
     - L121: down only, plus reset refused.
     - Delete L140, because reset is refused whatever the confirmation.
     - L151: assert that the four keys are absent.
     - Add the T01 negatives in [PROOF](VERIFICATION.md#t01).
   - `stack-run.test.mjs`: delete L8–11 and the L101 test. Keep L64.
   - `stack-operation.test.mjs`: change only what the runner-signature edit requires.

Check:

```bash
node --test scripts/repo-tools/stack-lifecycle.test.mjs scripts/repo-tools/stack-run.test.mjs scripts/repo-tools/stack-operation.test.mjs scripts/repo-tools/stack-preflight.test.mjs scripts/repo-tools/stack-health.test.mjs scripts/repo-tools/infra-layout.test.mjs
```

For `infra-layout.test.mjs`, only the baseline failures may remain.

Stop if any down/lock/FD 9/allowlist test needs an assertion change.

Receipt: counts against the baseline, the negative results, and the closure search.

## T02 | Router, acceptance hint and dependent docs | PLANNER-READY

DEPTH=PATCH.

May write:
- `scripts/repo-tools/offscreen.mjs` (`release` case, HELP.root L36, HELP.release), `scripts/repo-tools/offscreen.test.mjs`;
- `scripts/repo-tools/stack-acceptance.mjs` L136–141, `scripts/repo-tools/stack-acceptance.test.mjs`;
- docs:
  - `infra/README.md` ("Recovery-only navigation", Refused bullet);
  - `docs/technical/platform/infrastructure-operator-experience.md` L21;
  - `docs/technical/platform/local-developer-platform.md` L36;
  - `docs/runbooks/local-development.md` L35 and "Local dependencies" L76–80, L100, L102;
  - `infra/verification/CAPABILITIES.md` L52.

Steps:
1. `release` accepts `status|down`; `up` is refused before `delegate`. HELP shows `release status|down`.
   - In `offscreen.test.mjs`, delete the case `[['release','up'],[ENTRYPOINTS.stack,'up']]` at L93 and add the T02 negative.
   - Leave the B1a hunks (`cluster`, `platform`) untouched.
2. Acceptance: delete the cold `--execute` branch, so that `commands` is `[]` in cold mode. Add a test: cold with `execute: true` gives `commands` `[]`, and `formatAcceptanceReport` contains no `stack:up`.
3. Docs:
   - Refused bullet: `stack.mjs up|reset` are rejected before any observation, and `offscreen release up` is no longer a route.
   - Operator-experience routes: `release status|down`.
   - L36: `stack:status` and `stack:down` are legacy recovery only.
   - `local-development.md`: replace the `stack:up` instructions and code block with "the kind release lab is retired; deployment testing: `deployment-testing.md`; recovery: `infra/README.md#recovery-only-navigation`". Leave the Docker Desktop repair paragraph and the `infra:repair` text unchanged; that decision is held by §4.
   - REL-01 owner column: "legacy `stack:up` retired; native procedure `docs/runbooks/deployment-testing.md`"; status unchanged.
   - `local-developer-platform.md` L43 (target-only `stack:up --profile`) is NO-OP and is reported to INFRA as stale target text. B1b does not remove a recorded target.

Check:

```bash
node --test scripts/repo-tools/offscreen.test.mjs scripts/repo-tools/stack-acceptance.test.mjs scripts/repo-tools/root-command-surface.test.mjs
```

Then run the [closure gate](VERIFICATION.md#closure-gate).
