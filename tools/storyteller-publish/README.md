# @offscreen/storyteller-publish

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Operator CLI for validating and publishing built-in Storyteller profiles, and any skills they list, from `content/storyteller/`.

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
| `<key> refused:<code>` | A typed refusal; nothing of the profile was written. `invalid-manifest`: the manifest fails its schema; `invalid-content`: the body or assembled content fails the profile schema; `body-mismatch`: a valid body that is not the manifest's bytes; `skill-mismatch`: the prepared skills are not the manifest's |
| `<key> unexpected-error [sqlstate=…]` | An exception outside the publication contract; its outcome is not established. Later profiles still run. Run `publish` again with the same content |
| `<key> not-published operation=… [phase=…] [sqlstate=…]` | Definitively not published; skill versions stored earlier may remain, inert |
| `<key> unknown operation=profile phase=commit … readback=absent\|mismatch\|failed` | Not resolved; run `publish` again with the same content to read back or replay |
| `<key> archived\|restored changed=true\|false operator="…"` | The state is current; `changed=false` means it already was |
| `<key> not-changed\|unknown phase=… operator="…"` | Definitively unchanged, or uncertain. Run the same command again: it sets the same state, and `changed=false` means it already was |

Lines carry the SQLSTATE at most, never a database message, query parameter or connection string. Only argument errors, invalid database setting names and release-tree validation errors are printed as text.