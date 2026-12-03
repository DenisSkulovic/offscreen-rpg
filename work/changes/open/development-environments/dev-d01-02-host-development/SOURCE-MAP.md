# Source map

| Current path / anchor | Required delta / owner |
| --- | --- |
| `package.json` scripts `dev`, `dev:new`, `dev:reserve`, `dev:attach`, `dev:status`, `dev:stop` | DEV sole root command owner, preserve all unrelated scripts including DB custodian changes. Retire old launch aliases only at coordinated cutover; actual recovery status/stop explicit native legacy CLI until disposition. |
| `.env.example` old DATABASE_URL, REDIS_URL, document and Temporal defaults | replace with nonsecret setup instructions and port example; no live credentials or unrelated foundation settings. |
| `.gitignore` `.env`, `.env.*`, `!.env.example` | generated files already ignored; no broad new ignores. |
| `apps/api/package.json` dev at API target `44644ef1` exact native `tsc-watch -p tsconfig.json --noClear --noEmitOnError --onSuccess "node dist/src/main.js"`; `apps/web/package.json` at `d4436540` still local-compat | A1 Web owner must remove OFFSCREEN_WEB_PROFILE and use native next dev; add only `dev:host` alias in each after owner coordination, no overriding selected `dev` or auth scripts. |
| `apps/api/src/config/env.schema.ts`, `apps/web/next.config.ts`, old `src/server/web-profile.ts` | API_HOST/PORT, new fixed `API_INTERNAL_URL` exact loopback port and native dev-only rewrite owned by app owners; must be present before native launch. No rewrite table in DEV. |
| `packages/foundation/db/src/migrations/cli.ts:main`, `src/migrations/migrate.ts:applyMigrations`, `packages/foundation/db/package.json:migrate` | DB target `e2a2d43b` still old CLI; require accepted explicit DB/role check and confirmed history/settlement. Direct compiled CLI avoids its old `--env-file-if-exists` path. |
| `turbo.json:tasks.build`, `tasks.dev` and actual app/workspace manifests | native dependency build `turbo run build --filter=@offscreen/api^... --filter=@offscreen/web^...`; native pnpm parallel filtered `dev:host`, no Turbo credential propagation. Preserve build/test/cache policy outside this scope. |
| New `compose.yaml`, `infra/development/postgres-init.sh`, README from DEV-01 | native explicit project/env/file/context, loopback and first-empty role bootstrap. |

Node 24.19 `util.parseEnv` is the native dotenv parser; do not use `node --env-file ... --run` as an environment propagation assumption (Node CLI notes env-file values not passed to --run). No custom process supervisor, no arbitrary shell source. Bash is only a thin exec/config boundary; native pnpm process behavior remains a native proof obligation.
