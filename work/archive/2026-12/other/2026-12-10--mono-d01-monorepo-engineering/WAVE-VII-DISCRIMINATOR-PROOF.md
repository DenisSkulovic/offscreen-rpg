# MONO-D01 | N-vs-T selection discriminator receipt (2026-12-06)

**Standing:** owner-authorized bounded experiment, run by the Wave VII local coordinator. It is evidence for selection, not selection, ratification or commission.

**Source:** committed `main` `aae1a11f1d…` (see `summary.json`), with three disposable copies in a session scratch directory. Real checkout, manifest, lockfile, CI and Dockerfiles untouched.

**Pins:** Node 24.19.0, pnpm 11.19.0, Turbo 2.10.13 (existing), Nx 24.1.1 core only, dependency-cruiser 18.9.0.

**Limits held:**

- Sequential commands, about 130 s of command time against a 20-minute budget.
- The public registry was used only for lock resolution and the two frozen installs, with a scrubbed environment (fresh `HOME`, no npm credentials, normal pnpm supply-chain verification) and the local content-addressed store as cache.
- Prune, build, test and cost legs ran inside a network namespace (`unshare --net`).
- No Docker, live services, remote cache or providers.

**Specimens:** [`specimens/wave-vii-discriminator/`](prototypes/wave-vii-discriminator/)

| File                           | SHA-256                                                            |
| ------------------------------ | ------------------------------------------------------------------ |
| `mono_c2.py`                   | `a4ae06295ed4787c093ff0d23a232182d6eb309c5fb005524687513c03d6ebd1` |
| `mono_c2_nx.py` (Nx leg rerun) | `78924af8c54e5bec3204ca2311d10659adb19b062958e9e249c4fa3c2f27db81` |
| `summary.json`                 | `32a7f7cb5d637cc7004d90b5556d491ca5d8b9090a09c75cd213023aa71b9c67` |

Local paths in the specimens are replaced by placeholders.

**Setup deviations, recorded:**

- The first Nx leg failed before running any task. The socket path under the long scratch path was too long, which is a setup error, not an Nx result.
- The rerun moved Nx workspace data to a short directory. It also set `NX_ALLOW_INSECURE_DIRECTORIES=true` for the offline Nx leg only. The user namespace maps real root to uid 65534, so Nx rejects `/tmp` ancestry. The real scratch root is mode 700 and owned by the runner user.
- No supply-chain or peer policy was relaxed.
- Turbo ran with the existing configuration. The `--no-daemon` flag is deprecated and has no effect.

## A. Lock resolution of the minimal candidates

| Configuration                    |        Packages | Snapshots | Existing importer entries changed | API / Web production closure (snapshots) |
| -------------------------------- | --------------: | --------: | --------------------------------: | ---------------------------------------- |
| Baseline                         |           1,132 |     1,136 |                                 — | 519 / 97                                 |
| **T**: + dependency-cruiser      | 1,159 (+27 net) |     1,164 |                             **0** | 519 / 97, identical                      |
| **N**: + nx + dependency-cruiser | 1,225 (+93 net) |     1,230 |                             **0** | 519 / 97, identical                      |

- Both candidates drop `ignore@7.0.9` and add 28 (T) or 94 (N) package records.
- Minimal Nx core reproduces **none** of the seven peer-context changes in the earlier [lock/release receipt](WAVE-VII-LOCK-RELEASE-PROOF.md). Those came from `@nx/conformance` (via `@nx/js`).
- Nx core costs 66 package records more than T, and neither candidate changes any existing resolution.

## D. Structural release prune (offline, existing Turbo prune)

| Pruned lock |          API |          Web | Root tools carried into the build stage |
| ----------- | -----------: | -----------: | --------------------------------------- |
| Baseline    |          818 |          771 | turbo                                   |
| T           |  849 (+3.8%) |  802 (+4.0%) | turbo, dependency-cruiser               |
| N           | 930 (+13.7%) | 887 (+15.0%) | turbo, nx, dependency-cruiser           |

- All six prunes exited 0.
- N keeps Turbo for packaging, so it runs two task tools.
- Build-lock records are not image size. Frozen pruned install, image build and runtime stay downstream qualification.

## B. Output correctness, same cure in both

**Cure applied to Authn in every variant:**

- The production build cleans `dist/` and compiles `src/` only.
- Tests compile to a cleaned `build/test/` and run from there.

**Scenario:**

- s1: add a sentinel source module and a sentinel test.
- s2: delete both.
- s3: restore both.
- s4: delete both again.

s3 and s4 are cache-restore steps.

| Variant            | Deleted test executed in s2/s4 | `dist/` orphan after s4 restore      | s3/s4 time |
| ------------------ | ------------------------------ | ------------------------------------ | ---------- |
| T, build cached    | no / no                        | **`zz-sentinel.js`, `.d.ts` remain** | 0.1 s      |
| T, build cache off | no / no                        | none                                 | 1.5–1.6 s  |
| N                  | no / no                        | none                                 | 0.3 s      |

- With the cure, no variant ever executes a deleted test. The defect behind MONO-D01-04's deferral is solved without changing scheduler.
- The only remaining observed difference is orphan files in a local `dist/` after a Turbo cache restore. No known consumer of the tested Authn sentinel leftovers was found:
  - No workspace export map uses a wildcard, and no runtime code scans `dist/` (tracked search at `aae1a11f1`).
  - `.dockerignore` excludes `**/dist` and `**/.turbo`.
  - CI keeps no Turbo cache, so release images and CI always build clean.
- This supports only that bounded conclusion. It does not prove every future stale artifact in every package harmless.
- Measurement limit: the runner recorded sentinel presence and command output. It did not compare complete artifact hashes across consumers.

## Cost samples (offline, API build closure of 4 tasks)

| Variant                |  Cold |  Warm |
| ---------------------- | ----: | ----: |
| Turbo, cached          | 3.9 s | 0.1 s |
| Turbo, build cache off |     — | 3.4 s |
| Nx                     | 6.3 s | 0.5 s |

These are single samples on one workstation, not a benchmark.

## Not run

- Enforcement parity (C): reused from the [real workspace receipt](WAVE-VII-REAL-PROOF.md). dependency-cruiser rules are identical under N and T.
- Frozen pruned install, image build, non-root runtime, migration CLI/journal.
- Full CI.
- Nx project-graph navigation value, which is qualitative.
