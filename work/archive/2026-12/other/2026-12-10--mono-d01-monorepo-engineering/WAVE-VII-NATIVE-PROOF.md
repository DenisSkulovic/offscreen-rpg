# MONO-D01 | Wave VII native comparison receipt

**Standing:** historical experimental evidence, not an accepted specification or production qualification. Owner-operated WSL execution on 2026-12-06. Published fixture commit `cb38bcaeab1b45b0cb7bf0fe8f1fda319d21efaf`; owner checkout census `e5f160d129e33833d0dfa5a35b26247117bc8fbe`; planner main refresh `a5a049a012421ce31b669d081d960f0fce9053b4`. The comparison from census revision to refreshed main contains only policy/design/session documentation changes. The larger comparison from source baseline `a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6` likewise has no changes to runtime code, manifests, CI or active tooling. Local dirty state and operational resources were not independently inspected.

## Provenance

- Owner ran `mono-d01-run-comparison.py --install` from primary `main`. [Exact runner source](prototypes/run-comparison-v2.py) is preserved as experiment evidence, not a supported repository command.
- Original attachment `mono-d01-proof-rrnh6wip.zip`, SHA-256 `7757c42797ff4e942ef07fa1c45179fd9cb1d76ce56247d28e56a928b47d0c82`; inspected archive containing summary, exact argv/exit/timings, stdout/stderr, graphs, synthetic lock and committed census. Raw attachment retained by owner; not copied into repository. [Command records](prototypes/wave-vii-native-command-records.json) preserve summary data with scratch and local owner paths normalized. Do not treat this summary as a replacement for raw logs where further adjudication is required.
- Fixture Git blobs: `native-comparison-v2.py` `69c5bc75771025fdf497db574803e4ba0700714a`; `static-census-v2.py` `e27877189efec1723abb241902963321b7098e8d`. Both verified by runner. Runner's preflight passed. Public registry scratch install succeeded with scripts disabled; native execution in separate network namespace. Node 24.19.0, pnpm 11.19.0, Turbo 2.10.13, Nx/Conformance 24.1.1, dependency-cruiser 18.9.0. Installed 294 packages across all tools together, 8.9s installation; not a per-tool footprint comparison. No repo write, provider, cluster, migration or release action reported.
- 70 command records, completion reached, no fatal blocker in runner; individual nonzero exits are observations rather than PASS verdicts.

## Boundaries: adjudicated against diagnostics

The safe baseline has Browser and Workflow -> Bridge -> Auth/schemas actual imports; Bridge declares Provider but initially does not import it. Turbo denies the _declared_ transitive Provider dependency in the positive case. Nx graph contains the declared Bridge->Provider static edge; Conformance tests direct project edges, so the baseline passes. Dependency-cruiser reports successful safe resolution. Neither whole-project model can distinguish all safe and unsafe subpaths of Auth.

| Mutation                                           | Turbo                                                                                          | Nx Conformance                            | Dependency-cruiser                                                 |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------ |
| Safe schema                                        | exit 1, provider tag deny (false rejection for this runtime-closure requirement)               | exit 0                                    | exit 0                                                             |
| Bridge imports Auth root                           | exit 1, unchanged baseline diagnostic                                                          | exit 0, misses runtime violation          | exit 2, both protected roots reach auth/src/index.js               |
| Bridge imports Auth/db                             | exit 1, unchanged baseline diagnostic                                                          | exit 0                                    | exit 2, both roots reach auth/src/db.js                            |
| Bridge imports Provider                            | exit 1, unchanged baseline diagnostic                                                          | exit 0                                    | exit 2, both roots reach provider/src/index.js                     |
| Bridge literal dynamic Provider import             | exit 1, unchanged baseline diagnostic                                                          | exit 0                                    | exit 2, both roots reach provider/src/index.js                     |
| Browser directly imports Auth root                 | exit 1, unchanged baseline diagnostic                                                          | exit 0                                    | exit 1, browser-no-server-closure                                  |
| Browser private Auth subpath                       | exit 1, unchanged baseline diagnostic                                                          | exit 0                                    | exit 1, no-unresolved for @mono/auth/src/schemas.js                |
| Browser relative cross-package import              | exit 1, specific `import ... leaves the package` plus baseline deny                            | exit 0                                    | exit 0; configured rules omit this policy, not capability disproof |
| Browser undeclared Provider                        | exit 1, specific `cannot import package ... because it is not a dependency` plus baseline deny | exit 0                                    | exit 1, no-unresolved for @mono/provider                           |
| Retag whole Auth node-only (safe import unchanged) | exit 1, Auth and baseline denies                                                               | exit 1, direct browser -> Auth tag denial | exit 0                                                             |

Turbo's unchanged negative results are inconclusive for those newly injected violations, not successful runtime protection. Nx direct negative proves configured Conformance rule is active, not that every possible Nx configuration fails. The wildcard constraint did not waive the specific direct deny in the retag case. Nx ESLint plugin NOT RUN; distinct rule with additional capabilities. The fixture's source graph rules use hardcoded paths, not a generic production rule set. Native runtime bundles, type-only edges, computed imports, require, cycles, direct Node builtins, and package-internal aliases NOT RUN. Private/undeclared failures demonstrate observed resolution behavior under the exact fixture and pnpm layout; general declaration policy under root-hoisting needs separate proof. No source or runtime isolation is certified by project metadata alone.

## Task/cache behavior

Both native task graphs execute auth/build, provider/build, bridge/build, browser/build; both test commands succeeded. Artifact SHA-256 before deletion and after cache restoration in both cases `9a3dfb50bec3ccdcb2138ce1af561eaac109c27b778f199f91aa9ed0e54b15c9`.

| Tool  | Cold build | Warm restore | Cache hits | Deliberate dist/orphan.js after restoration |
| ----- | ---------: | -----------: | ---------: | ------------------------------------------- |
| Turbo |     1.316s |         25ms |        4/4 | remained                                    |
| Nx    |       1.2s |         10ms |        4/4 | removed                                     |

Observed local cache restoration behavior is a material B2 discriminator, not a general guarantee for all configurations. The synthetic build deletes its owned dist before fresh copy, so the experiment cannot establish real tsc delete/rename behavior or Next writer concurrency. Timing is a single toy run, not a benchmark. Both warm artifacts restored correctly. Turbo stale orphan is a confirmed fixture defect relative to desired exact output restoration, even while command exits zero. Nx passes this narrow output-directory restoration case.

## Affected selection

For dirty, committed, untracked and deleted Bridge source, both report Bridge, Browser, Workflow (not Unrelated); Turbo dry plans include their test tasks and required upstream build tasks. Clean comparison returns no work; both missing refs return exit 1 with actual Git diagnostics, not silent empty success. Nx `--base` with no `--head` captured local changes; extra `--uncommitted` run exited 1 because the flags are mutually exclusive. That is a runner command defect, not a missing capability; default local comparison independently succeeded. Use either `--base=<valid ref>` (local) or `--base=<valid ref> --head=<valid ref>` (committed) for intended scopes. Explicit fallback handling, shallow clones, root/global changes, deleted/renamed workspace manifests, CI lane parity and real source-consumed packages remain unqualified.

## Committed census

At `e5f160d129e33833d0dfa5a35b26247117bc8fbe`: 76 root scripts, 22 non-root workspace manifests, 306 tracked scripts/tools files (including tests, docs and fixtures), 4,586,722 bytes. Static collector has 355 distinct lexical reference keys, 4,256 candidate matches; 262 of 306 tool paths have at least one lexical reference. No oversized/undecodable text paths reported among selected suffixes. The scan omits lockfile and other file types, non-colon command aliases and untracked/dirty state; matches include docs/tests/declarations and ambiguous basenames. Neither 44 paths with no match nor a single match justifies deletion or active classification. Semantic/caller custody remains required. Counts corroborate earlier enumeration, not a blanket review of all files.

## Remaining proof and authority

No actual Offscreen Next/Temporal bundle or replay, TypeScript output race, Nx packaging/prune replacement, real CI task parity, performance/footprint comparison or independent committee verdict. No construction commission, B2 release, C/D acceptance, retirement or tool selection follows. The current [candidate](WAVE-VII-CANDIDATE.md) owns proposed next steps; this receipt preserves observed evidence only.
