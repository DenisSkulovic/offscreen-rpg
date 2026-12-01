# Owner-executed qualification procedure | DRAFT, NOT AUTHORIZED

Do not run until IF-E1-17 is joined, its offline closure passes, and the owner has issued an explicit live-qualification commission.

Prerequisites (owner confirms): local WSL2 Docker daemon available; pinned Postgres image already local (`tools/verification/resources/postgres/image.pin`, no pull); dev Temporal reachable only at `127.0.0.1:7233`; clean checkout at the exact source SHA on `implementation/inference-foundation`; no `DATABASE_URL`, `PG*`, provider, OTLP, `TEMPORAL*` variables set; no provider key present anywhere in the environment; private custody directory `chmod 700` owned by the user, outside the repo.

```
cd /home/dskul/projects/offscreen-rpg-inference-foundation
git status --porcelain            # must be empty
SHA=$(git rev-parse HEAD)         # record it; must be the commissioned SHA
PRIVATE_DIR=$HOME/.offscreen-if-e1-qualification/$SHA; mkdir -p -m 700 "$PRIVATE_DIR"
pnpm exec turbo run build --filter=@offscreen/db... --filter=@offscreen/temporal-runtime... --filter=@offscreen/agent-core... --filter=@offscreen/inference... --filter=@offscreen/inference-custody-cli... --filter=@offscreen/story-engine... --filter=@offscreen/chamber... --filter=@offscreen/usage-custody...
OFFSCREEN_INFERENCE_QUALIFICATION=authorized node tools/verification/suites/packages/inference/qualify.mjs --live --scope sql --source-sha "$SHA" --custody-dir "$PRIVATE_DIR"; echo exit=$?
```
Run order: `--scope sql` first (successful result is `PARTIAL`, not qualification); fix forward through a planner-reviewed correction if any group fails; then `--scope native` (also `PARTIAL`); the accepted qualification result is only a full `--scope all` run (default when `--scope` is omitted) at one SHA with verdict `PASS` and journal correspondence true. Bring back: the printed JSON verdict, the journal file, `$PRIVATE_DIR` listing (no secrets in it by construction), and `docker ps -a --filter label=…` showing zero residual owned containers. Never run cleanup against unowned containers; for any `unresolved` entry use only the acknowledged container id in the journal. No provider key, funding or deployment is part of this procedure.
