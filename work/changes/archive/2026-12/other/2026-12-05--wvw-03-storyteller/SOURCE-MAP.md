# WVW-03 | Source map

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `packages/domain/storyteller/` | Absent. Already named in `eslint.config.mjs:439` and `module-graph.mjs:94` | New package |
| `scripts/repo-tools/module-graph.mjs:91–96` | `SQL_FREE_CLOSURE_ROOTS` includes `@offscreen/storyteller` | Remove that entry |
| `eslint.config.mjs:439–474` | Storyteller block bans `@offscreen/db` | Lift the db ban |
| `eslint.config.mjs:90` | Server-only specifiers regex | Add the three new names |
| `packages/ai/agents/src/skills/parse.ts` | Strict SKILL.md profile (name pattern, bounds) | Rules carried into the publication check; file not edited here |
| Mastra 1.82.0 | `collectSkillForPublish(source, path) → {snapshot, tree, blobs, files}`; `BlobStore` abstract (`init`, `put`, `get`, `has`, `delete`, `putMany`, `getMany`, `dangerouslyClearAll`); `CompositeVersionedSkillSource(entries[{dirName, tree, versionCreatedAt}], blobStore)`; `InMemoryBlobStore` | Used |
| `tools/db-migrations/src/registry/index.ts` | Two partitions | Add `./storyteller.js` |
