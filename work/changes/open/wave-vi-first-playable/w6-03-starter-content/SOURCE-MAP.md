# W6-03 | Source map

`content-packages` was verified on `main` at `9ec1a05f4`, where it is identical to `implementation/domain-wave-v` at `26a3e2d2f`. `story-play` does not exist yet: WVW-07 creates it, and WVW-08 adds the publication files. Its anchors are the WVW-07/08 packets until they join.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `packages/domain/content-packages/package.json` | ESM; only `zod`; test = build then `node --test test/*.test.mjs`; no consumer in the workspace | New tests only; no dependency |
| `src/index.ts:1–60` | Exports world, rules and strict v1 start schemas and directory readers | Plus the `narrative-start`, template and release exports (T01–T03) |
| `src/start/schema.ts:1–188` | v1 start requires `rules`, up to 8 `worlds` and document kinds including mechanics | Untouched (SCP §5: beside, never loosened) |
| `src/start/import.ts:43–80` | Strict descriptor; `readSourceFile` with byte bounds; fatal UTF-8 `TextDecoder` | Pattern for T03 |
| `src/shared/source-files.ts:52–136` | `readSourceFile(root, logicalPath, maximumBytes)`: `O_NOFOLLOW`, per-component `lstat`, root containment | Reused (T03) |
| `src/shared/document-schema.ts` | `logicalDocumentPathSchema` | Reused for document paths (T01) |
| `content/` | `rules/`, `starts/`, `worlds/` engineering fixtures only; no `starter/` | `content/starter/**` (T04) |
| CATALOGUE "Prepared experience draft" fences | Recomputed 2026-12-06: 1346/`d8b176b7`, 514/`e92b5a12`, 624/`8809e2ed`, 535/`519cd9d7`, 788/`521e871a`, equal to the SCP §5 table | T04 acceptance |
| WVW-08 [CHANGE](../../../archive/2026-12/other/2026-12-06--wvw-08-writer-publication/CHANGE.md) item 3; [TASKS](../../../archive/2026-12/other/2026-12-06--wvw-08-writer-publication/TASKS.md) T04 | `publishPreparedOpening(tx, {storyId, admissionId, release})`, with `release = {key, version, digest, passage, documents}`; unexported; production byte verification assigned to SCP construction | Production entry (T05) |
| WVW-07 [CHANGE](../../../archive/2026-12/other/2026-12-06--wvw-07-story-play-working/CHANGE.md) admission table | `purpose` includes `prepared-opening`; base 0; never an attempt | Consumed by the native case |
| W6-02 T04 and T06 | `builtinReleaseDigest`; `content/storyteller/profiles/novelist/profile.json` | Cross-check (T04, T05) |
| W6-01 T01 | `INVENTION_DOMAINS`, `INVENTION_LEVELS` in Stories | Equality test (T05) |

**Gaps for the main session (not redesigned here):**
1. **Offered intentions are not in WVW-08's `release` value.** It lists `{key, version, digest, passage, documents}`, but a passage publication requires non-null `offered_intentions` (CONVERGENCE §3.1 CHECK). The WVW-08 packet should name `offeredIntentions` in `release` before WVW-08 dispatch. T05 stops if the joined body lacks it.
2. **Where START.md goes is undecided.** SCP §5 says it "mixes orientation and direction" and is never admitted world fact. No design states whether it becomes the Stories `direction`, a corpus document with a non-fact role, or presentation only. T05 delivers it as `start` in the verified value. W6-06 (the launch composition) needs that decision from the design owner.
