# @offscreen/storyteller-publish

Operator CLI for validating and publishing built-in Storyteller profiles and craft skills from `content/storyteller/`.

```bash
pnpm --filter @offscreen/storyteller-publish build
storyteller-publish check content/storyteller
storyteller-publish publish content/storyteller --operator <id> [--source-ref <sha>]
```

`check` validates manifests, profile bodies and skill trees without opening a database. `publish` runs the same validation, then persists releases through `@offscreen/storyteller` using `readDatabaseConfig()` from `@offscreen/db`.