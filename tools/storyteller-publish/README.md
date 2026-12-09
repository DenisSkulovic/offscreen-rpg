# @offscreen/storyteller-publish

Operator CLI for validating and publishing built-in Storyteller profiles and craft skills from `content/storyteller/`.

```bash
pnpm --filter @offscreen/storyteller-publish build
storyteller-publish check content/storyteller
storyteller-publish publish content/storyteller --operator <id> [--source-ref <sha>]
storyteller-publish archive <key> --operator <id>
storyteller-publish restore <key> --operator <id>
```

`check` validates manifests, profile bodies and skill trees without opening a database. `publish` runs the same validation, then persists releases through `@offscreen/storyteller` using `readDatabaseConfig()` from `@offscreen/db`. `archive` and `restore` set one built-in's archive state. The database credential is the authority; `--operator` is attribution only.

Each command prints one line per key and exits nonzero unless every key settled:

| Line | Meaning |
| --- | --- |
| `<key> published`, `<key> replayed` | The release is recorded |
| `<key> replayed … readback=match` | An unknown commit was resolved by reading the exact release |
| `<key> refused:<code>` | A typed refusal; nothing of the profile was written |
| `<key> not-published operation=… [phase=…] [sqlstate=…]` | Definitively not published; skill versions stored earlier may remain, inert |
| `<key> unknown operation=profile phase=commit … readback=absent\|mismatch\|failed` | Not resolved; run `publish` again with the same content to read back or replay |
| `<key> archived\|restored changed=true\|false operator="…"` | The state is current; `changed=false` means it already was |
| `<key> not-changed\|unknown phase=… operator="…"` | Definitively unchanged, or uncertain; check the state before repeating |

Lines carry the SQLSTATE at most, never a database message, query parameter or connection string.