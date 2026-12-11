# DEV-06B | Shared Node attach debugger configuration

Compact direct Change, commissioned by the owner on 2026-12-09. **Done at source scope.** Candidate `10788f00f9f2c567005f8b59779c8f449091825f` independently accepted by ChatGPT on 2026-12-09. Squash-joined to `main` at `56f289bd8` (candidate `10788f00f`).

## Outcome

Track a shared Cursor/VS Code `launch.json` attach configuration for local API or Worker `node` children under `pnpm dev`, without permanent inspector ports or launcher changes. Ignore other `.vscode/*` paths while allowing `launch.json` in Git.

## Baseline

| Ref                | SHA                                    |
| ------------------ | -------------------------------------- |
| Integration target | `main` `db9e72c95` (post DEV-06A join) |
| Branch             | `change/DEV-06B-node-debugger`         |

## Proof

| Check                                                 | Result                    |
| ----------------------------------------------------- | ------------------------- |
| `.vscode/launch.json` JSON parse                      | PASS                      |
| `pnpm exec prettier --check .vscode/launch.json`      | PASS (closure correction) |
| Node v24.19.0 inspector on `SIGUSR1`                  | PASS (candidate receipt)  |
| Cursor/VS Code process-picker attach to API or Worker | NOT RUN                   |
| TypeScript breakpoints in original sources            | NOT RUN                   |

NOT RUN: CI, full workspace build/typecheck, interactive debugger qualification.

## Changed paths

- `.gitignore`
- `.vscode/launch.json`
- `docs/runbooks/development.md`
