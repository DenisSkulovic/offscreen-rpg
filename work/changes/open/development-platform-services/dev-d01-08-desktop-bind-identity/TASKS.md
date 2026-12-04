# DEV-D01-08 | Tasks (PROPOSED, no dispatch)

**Prerequisites:** independent readiness and an owner/coordinator commission. One executor in the linked worktree `change/dev-d01-08-desktop-bind-identity`. No daemon, no image pull, no dependency change, no real role files in offline tests. Stop on interface contradiction.

## Source anchors

| Anchor | Fact |
| --- | --- |
| `scripts/dev-actions.sh:56-122` `VERIFY_JS` | `want` labels (`working_dir`, `config_files`) and each `spec.mounts[].Source` compared by `!==` to `root + ...` |
| `scripts/dev-actions.sh:139-141` | `host` must match `^unix:///...` |
| `scripts/dev-actions.sh:29,32,41,237,244` | every call passes `--context "$DOCKER_CONTEXT"` (unchanged) |
| `infra/development/launcher.test.mjs` (1,275 lines) | fake-docker launcher tests; extended, not rewritten |
| `infra/development/config.mjs:150,486` | context stays one ordinary name (unchanged) |

| Task | Writes only | Proof |
| --- | --- | --- |
| T01 identity module | new `infra/development/docker-identity.mjs`, `infra/development/docker-identity.test.mjs` | `node --test infra/development/docker-identity.test.mjs` |
| T02 launcher | `scripts/dev-actions.sh`, `infra/development/launcher.test.mjs` | `bash -n scripts/dev-actions.sh`; `node --test infra/development/*.test.mjs` |
| T03 docs and gate | `docs/runbooks/development.md`, `infra/development/README.md` | parent: scope diff, `git diff --check`, rerun T01/T02 |

**T01.** Export `sameBindSource(reported, intended, env, io)` and `acceptEngine(contextName, endpoint, probe, env, io)` returning `{ok:true, via}` or `{ok:false, code}`. `io` injects `statSync`, `realpathSync`, `wslpath`, `readdir`. Rules exactly as in [CHANGE](CHANGE.md) decision 1-3. Negative table (each a named case, each asserts `ok:false` and the code):
- foreign checkout: opaque entry for another checkout's file (inode differs, hash matches the other path);
- wrong mount: right checkout, wrong file (inode differs);
- wrong engine: `npipe` other than `dockerDesktopLinuxEngine`, `tcp://`, `ssh://`, other context name on the Desktop pipe, probe `OperatingSystem` other than `Docker Desktop`;
- ambiguous mapping: two reported sources resolving to one entry; symlinked intended path escaping the checkout;
- unavailable evidence: absent `/mnt/wsl/docker-desktop-bind-mounts/<distro>/<hash>`, `stat` throws, empty `WSL_DISTRO_NAME`, wrong distro, uppercase/short hash, matching prefix with non-matching hash, matching filename and contents but different inode;
- UNC with another distro, case/separator variants or trailing separators refused; `wslpath` failure refused;
- hard link: inode equal, hash of another path → refused; `st_dev` differs with equal `st_ino` → refused; mount entry is a symlink or non-regular → refused; intended `P` containing a symlink (`realpath(P) !== P`) → refused; a directory source → refused;
- `verifyBindMounts`: two reported sources resolving to one entry, an unmatched reported source, and a missing expected mount → refused.
Positive: exact, UNC, opaque with matching inode+hash.

**T02 test boundary (readiness HIGH-1/2).** The launcher tests run `VERIFY_JS` in a real `node -e` and cannot inject `io`, so they cover **only** the exact form, the UNC form (derived from a test-controlled `wslpath` shim on a scrubbed `PATH`, if the existing harness allows one, otherwise exact only) and the engine rule. The opaque form is proven only by the T01 unit tests with injected `io` and natively at D4-G02. There is no test seam to override the mount base. The stub gains an `info` case and a `desktop-linux` context fixture (`setupHost({context:'desktop-linux'})`, endpoint `npipe:////./pipe/dockerDesktopLinuxEngine`); the context inspect format becomes `{{.Endpoints.docker.Host}}|{{.Endpoints.docker.SkipTLSVerify}}`. A `unix:///` context triggers **no** `info` probe, so its argv assertions are unchanged. Existing tests keep passing; exact-argv assertions change only for the added calls, each listed in the receipt.

**T02.** In `VERIFY_JS`, replace the path `!==` comparisons for bind `Source` and the two path labels with calls to the module (passing `root`-derived intended paths); keep every other check. In `resource_state()`, call `acceptEngine`; a context failing it keeps the existing refusal text. Launcher tests (fake docker + fake io): Desktop pipe context accepted and a PostgreSQL/Redis/Temporal resource recognized with UNC and opaque sources; foreign checkout, wrong mount, wrong engine, ambiguous and unavailable evidence each refuse with zero container mutation (no `rm`, `stop`, `up`).

**T03.** Runbook states the three forms, the identity check and the exact context allowlist, from the actual source only. Say plainly that no Unix-socket route exists on this machine and that native launcher proof is NOT RUN until PROOF D4-G01.
