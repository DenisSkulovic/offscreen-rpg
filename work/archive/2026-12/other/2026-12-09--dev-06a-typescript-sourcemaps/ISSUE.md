# DEV-06A | Node TypeScript source maps and API image stripping

Compact direct Change, commissioned by the owner on 2026-12-09. **Done at source scope.** Candidate `d7cf7e6ea85e03b87e433b621904d3c4836be161` independently accepted by ChatGPT on 2026-12-09. Squash-joined to `main` at `d3b36b86f` (candidate `d7cf7e6ea`).

## Outcome

Enable `sourceMap` on the shared Node TypeScript preset so first-party `dist` emits external `.js.map` files in local and CI builds. Strip those maps in the API production image after `turbo build` and before the runtime stage, pruning nested `node_modules` so dependency dist maps are not removed.

## Baseline

| Ref                | SHA                                    |
| ------------------ | -------------------------------------- |
| Integration target | `main` `49d6712ac` (pre-join)          |
| Branch             | `change/DEV-06A-typescript-sourcemaps` |

## Proof

| Check                                                                                                      | Result                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm exec turbo run build --filter=@offscreen/api --filter=@offscreen/worker`                             | PASS (prior candidate `eab88c8d6`)                                                                                                                                        |
| Disposable `find` fixture (first-party dist maps, plain `.js`, nested `node_modules` dist map)             | PASS — only first-party `*/dist/*.js.map` removed                                                                                                                         |
| `node --test infra/images/tests/native-artifacts.test.mjs`                                                 | PASS (8/8, correction tree)                                                                                                                                               |
| API image `offscreen-api:dev-06a-qual-tmp` built from candidate `eab88c8d67d7b0bf7f914aced09db0c6e6bfcbb5` | PASS — zero first-party dist `.js.map`; `apps/api/dist/src/main.js` and migration CLI path retained (receipt preserved; not rebuilt for prune-only Dockerfile correction) |

**Web image limitation:** `Dockerfile.web` ships Next.js standalone output only. It does not run the API map-stripping `find` step and was not qualified in this Change. Node `sourceMap` applies to packages on the Node preset, not the web preset.

NOT RUN: CI, full workspace build/typecheck, Web image build.

## Changed paths

- `packages/foundation/config/typescript/node.json`
- `infra/images/Dockerfile.api`
- `infra/images/tests/native-artifacts.test.mjs`
