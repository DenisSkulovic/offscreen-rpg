# D04-E1-02 | portable P01 receipt (early, not full P01)

Captured 2026-12-02 on the integration checkout of `implementation/campaign-scene-authority`. **Source joined at `32fcfa05913671fb621c0e38122eece009e407ba`** (02 merge); checked at descendant register commit `48891a48d1ba93656a615fb23b2299ee9142bf98` (only the register README differs; `git diff --stat` 1 file). Scope per [PROOF §1](PROOF.md): portable subset only. Full P01 (17), native P02–P07, actual browser/SSR/HTTP and joint acceptance are **NOT RUN**. Not a transfer permission.

## Commands and results (from repository root)

| Command | Exit | Result |
| --- | ---: | --- |
| `pnpm exec turbo run build --filter=@offscreen/campaign-authority...` | 0 | 10/10 tasks |
| `pnpm --filter @offscreen/campaign-authority exec node --test test/commands.test.mjs test/receipts.test.mjs test/scene.test.mjs test/isolation.test.mjs` | 0 | 32 tests, 32 pass (commands 7, receipts 7, scene 10, isolation 8), includes exact Vite browser-target probe, Node named ESM import, real-repo graph positive and synthetic web/story-interface -> campaign-authority rejection |
| `node --test scripts/repo-tools/module-graph.test.mjs` | 0 | 37/37 |
| `node scripts/repo-tools/module-graph.mjs --json` | 1 | pre-existing failure only; see graph |

Node `v24.19.0`; Vite `7.3.8` (via `@offscreen/web`).

## Graph diagnostics

Baseline (pre-edit, `3e432763deb7a84d5024e2a40d5587c590e26059`): availability ok, result `fail`, 1 error (`forbidden-authority-writer-import` at `packages/story-engine/src/campaign/action-executions.ts:44`, unrelated), 121 mismatches, 125 warnings, 0 SCCs. Joined: same result `fail`, 1 error, 121 mismatches; **0 new errors, 0 new mismatches, 0 new warnings, 0 new SCCs, 0 `forbidden-sql-free-closure`, no new source edge, no reverse or web -> D04 edge**. New declared edges are only D04 -> {story-interface, db, outbox, identity-persistence} dependencies and devDependency config. The whole-graph result is not reported PASS because of the unrelated pre-existing failure.

## Source blob identities (at `32fcfa059`)

| Path | Git blob |
| --- | --- |
| `packages/domain/campaign-authority/package.json` | `4f407e75ae3f121b9404717235cfa19e450059ec` |
| `packages/story-interface/package.json` | `8c78f31d75f2cf4cdbcc9e853a3888203e961f7b` |
| `packages/story-interface/src/narrative-campaign/identity.ts` | `367e5d4b6c5949014ae3fca6e5b5c4c92b68dac3` |
| `.../commands.ts` | `a9b7ff56d09c4fa8431a715c6f9c0d3d7480ce87` |
| `.../receipts.ts` | `13f5252d5317f6b8ba07243d09f654bf2d117ef5` |
| `.../scene.ts` | `177086ccee6ca415c82adc9d097b9556a38d99c4` |
| `.../index.ts` | `52c143da29a20a40a1f68a11fe4628d0c6e9a881` |

## Compiled artifacts (`packages/story-interface/dist/src/narrative-campaign`, SHA-256)

| File | JS | `.d.ts` |
| --- | --- | --- |
| commands | `e06b0ffa9bceca5439f8b06ae00dd8100f349ce2da1024fe3d6deef812090459` | `8588a5e4010e20d8f3d8fd58830be16118aade4ef34ef980858a5b5f91b9f38e` |
| identity | `a29299041552b4cd76a42c6eca1b046985f2ec5864dfddc1ba44c2e59950b36b` | `368dddb204bf6b0048461ab43d303e1ac7b136a08de5d475b9402c4ed86b7356` |
| index | `5a392bde4589a7651979fec41df932474b7e99d146781b2dfde4f00e42ed1a44` | `571f0cc51dfd5992798b5fdb62245970c97863edd24a22905501ed90712c4a29` |
| receipts | `48193be3f634dcd6807ecfbf1517dff9a912cfe78758ba55670aef0b47f9fbfc` | `87fe6a5b46634ded61c20b354a7407e1055e5a34cd2b5d27b45e22bb0e680756` |
| scene | `6c1eb8d737d7a740b753ad2d2a4eca0030026566236bdf7b6781882b49339378` | `3a81e594fa3e9412f6dbdc53ea3a65def9095ab4523442951227e6e1e1380aa5` |

## Planner-confirmation items (worker inferences, not contradictions)

- `commands.ts`: `storytellerProfile` hint is a profile-id string (<=160), `worldInvention` is the enum — matches the frozen specimen; PHYSICAL §2 prose reads as an enum for both.
- `scene.ts`/`receipts.ts`: viewVersion 1..2^31-1; history pages contiguous/descending/<=50 with `nextBefore` rules; collection cursor equals last item; choice description <=500 scalars (empty allowed); `compareReceipt` does not forbid forward state regression (spec silent).

D07/D09 may consume this receipt only with the same-source availability and affected-check repetition on their own authorized target after manifest reconciliation.
