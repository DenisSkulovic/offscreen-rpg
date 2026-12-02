# Frozen source consolidation | owner exception 2026-12-02

**Owner direction:** (1) consolidate the five frozen implementation lanes' published checkpoints on main for human-led legacy inventory, as a temporary, narrowly scoped exception to the completed-Design integration requirement; no source acceptance, qualification, deployment, migration application, activation, provider call or protected-data operation. (2) After the first pass held three branches for migration-number collision, the owner directed decisive completion: not in production; reconcile unapplied migration history into 0027/0028/0029. Development is frozen ([QUEUE](../../../QUEUE.md)); no further development commissioned.

**Integrated, `--no-ff`, all six frozen checkpoint SHAs are ancestors of main:**
- Library target `implementation/library-and-workbench` `5c2c0ec161551d29fe3f1b8d258f11defe8c2fd4`, then Library WIP `change/lib-e1-12-native-harness` `5f24fccc255d39cf77586677cb20bc1ed1b6e11f` (journey steps unfinished, focused tests failing; LIB-E1-12 not Done). Migrations 0025_small_wolfpack, 0026_library_revision_id_sha256.
- D07 `implementation/playable-campaign-integration` `a02e30c01f537cbecb7d0a67750453a4bc88bf02` (narrative routes unregistered; inherited module-graph blocker unresolved).
- D04 `implementation/inference-foundation` `17bc1b9f02bd1773be3f7b23dc1cd5d11e44f427` as migration 0027_inference_foundation_e1 (provisional; two Critical and nine High findings remain open).
- D06 `implementation/durable-story-execution` `cbc4881a256f15fce5eada012d8df7f51f6de5f4` as 0028_polite_eternity (native unqualified).
- Campaign authority `implementation/campaign-scene-authority` `ce70641dad19068ef13921ffb409c52e426dfe8b` as 0029_campaign_authority_e1.

**Migration reconciliation:** all of 0025 to 0029 are unapplied. Renumbered SQL is byte-identical to the branch file; only the journal entry (idx, tag, monotonic `when`), cumulative snapshot (derived by applying each branch's table delta over the previous terminal snapshot, then confirmed by `check:schema` offline generation: no-op), registry exports, identity pins and path/idx references (usage-custody schema test, inference contract closure, agent-worker catalog proof and scenario, campaign-authority isolation test) changed. Migrations 0000 to 0024 and any proof receipt at an earlier SHA are untouched; receipts naming `0025_*` for D04/D06/campaign refer to the pre-consolidation numbering. Any database that applied a branch's old 0025 must be recreated (owner: not production).

**Conflicts:** sessions and change catalogs/ledgers retain both sides (stale inference row replaced by the branch row); `story-interface` duplicate `./narrative-campaign` export kept once; lockfile importers regenerated offline.

**Checks:** conflict-marker scan; frozen lockfile; `check-history` and `check-schema` (0029, 106 tables); db-migrations 14/14 and 11/11; usage-custody 338/338; inference contract closure 6/6; agent-worker catalog proof 50/50; campaign-authority isolation 15/15. NOT RUN: all SQL, native, joint and Library focused tests (known failing at the checkpoint).

**Inactivity:** no change to deploy, Helm, Tilt, CI, API, web or worker entrypoints; the agent-worker narrative workload has no importer outside its own directory. Migrations only take effect if someone applies them.

**Freeze:** normal dispatch stays suspended. Next stage is owner-led legacy inventory (HOR-D02).
