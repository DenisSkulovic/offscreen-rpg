# DEV-01 | Align Node.js type declarations with the supported runtime

Compact direct Change, commissioned by the owner on 2026-12-08. **Done at source scope.** Candidate `15ac8f86ed62a349b470fb87acc69f070c02199f` independently accepted by ChatGPT on 2026-12-08. Squash-joined to `main` after refresh merge `bebdcedaf`.

## Outcome

The workspace catalog `@types/node` matches the supported Node 24 engine (`24.19.4` at selection time). `pnpm-lock.yaml` regenerated; no manifest exceptions outside the catalog.

## Evidence

| Check                                                                                                            | Result                                                           |
| ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                                                                                 | PASS                                                             |
| `turbo run typecheck --filter=@offscreen/api --filter=@offscreen/worker --filter=@offscreen/web` (with `^build`) | PASS                                                             |
| Direct workspace `@types/node` declarations                                                                      | All three use `catalog:` (`apps/api`, `apps/worker`, `apps/web`) |

## Changed paths

- `pnpm-workspace.yaml`
- `pnpm-lock.yaml`

NOT RUN: repository-wide lint, full CI, pruned release installs.
