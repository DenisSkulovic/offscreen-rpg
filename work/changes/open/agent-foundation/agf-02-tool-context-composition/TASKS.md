# AGF-02 | Tasks (PROPOSED)

**Dispatch prerequisites:** readiness review and a commission. Linked worktree `change/agf-02-tool-context-composition`. Writes only under `packages/ai/agents/`. Read [SOURCE-MAP](SOURCE-MAP.md) plus the dossier sections named in each card. No dependency or lockfile change.

| Task | Wave | Writes only | Proof |
| --- | --- | --- | --- |
| T01 seam types and exports | 1 | `src/turn/{ports,control-tools,index}.ts` (`control-tools.ts` exports `SKILL_CONTROL_TOOLS = ['load_skill_v1', 'read_skill_resource_v1'] as const`, readiness F10), `package.json` (exports only), new `test/unit/turn-closure.test.mjs` | `pnpm --filter @offscreen/agents build && pnpm --filter @offscreen/agents test` |
| T02 TOOL | 2 | `src/tools/local-tool.ts`, `test/fixtures/local-tools/{research,editing}.mjs`, `test/unit/local-tool.test.mjs` | same |
| T03 CTX | 2 | `src/context/{assemble-model-context,message-window}.ts`, `test/unit/model-context.test.mjs` | same |
| T04 CAP | 3 (after T02) | `src/composition/{manifest,discovery,assemble,bindings}.ts`, `test/fixtures/local-tools/catalog.mjs`, `test/unit/composition.test.mjs` | same |
| T05 barrels, docs and gate | 4 | `src/turn/index.ts` (add CTX, manifest, discovery), new `src/composition/index.ts`, `README.md` | Parent: `build`, `typecheck`, `test`, `pnpm repo:module-graph` (no new violation), `git diff --check`, scope diff (no edits to legacy paths) |

**Parallel eligibility (readiness F05).** T02 and T03 have disjoint write sets and import only T01's `ports.ts`, so they may run in parallel, each building in its own worktree copy (a shared `dist/` would race). T04 imports T02's `bindLocalTool` and binding types, so it runs after T02 (it may overlap T03). No task edits a barrel before T05. Otherwise dispatch serially.

## T01: seam types, exports and closure test

Copy record §3.2 types verbatim. `turn-closure.test.mjs` walks `dist/turn/**` and every relative import it reaches. It asserts:

- there are no `node:` imports and no Node built-in imports;
- there are no runtime `ai`, `zod`, `yaml` or `@temporalio/*` imports;
- the closure does not reach `dist/{tools,skills}/` or `dist/composition/{assemble,bindings,index}.js`.

## T02: TOOL (TOOL §§4–6, amendment, record §3.2)

Cases:

- Schema-only tools contain no `execute`.
- Unknown name, extra field, oversize UTF-8 input, duplicate or prototype key → refused before the operation.
- Per-call authorization recheck. A revoked call → `denied`, effect `none`.
- Stale revision → `recoverable` (`stale-revision`). The slot stays unbound, so a retry at the new revision commits once under the same business-intent ID.
- Same slot with identical facts after an applied effect → readback only. Different facts → conflict.
- Commit followed by a lost acknowledgement → `unknown` with a recovery reference. The slot stays held.
- Projection failure after commit → `failed`, effect `applied`.
- Abort before start → `cancelled`, effect `none`. Abort after commit → `cancelled`, effect `applied`.
- An unknown error is never classified as known no-effect.
- Every operation (absent or unauthorized object) returns the identical `not-available` shape.

## T03: CTX (CTX §4, §6, G-CTX-01…05)

Cases:

- Native `instructions` plus `ModelMessage[]`.
- Complete assistant and tool group pairing, including `error-json` for `recoverable`.
- Negative cases: orphan, missing, duplicate or wrong-name result, and a spoofed system message.
- Exact-boundary and one-over caps, using multibyte and JSON-escape inputs. Over cap → refuse, never truncate.
- A changed disclosure scope rejects the prior turn.
- Inputs are never mutated.

## T04: CAP (CAP §3–4, §7, amendment)

Cases:

- Ordered deterministic assembly from base plus environment attachments, with attachment provenance.
- A cross-attachment name collision → refused.
- Narrowing only.
- `AgentManifest` round-trips through `JSON.stringify`/`JSON.parse`.
- `resolveBindings` rebuilds identical bindings in a fresh import. A modified manifest (an added tool, a different version or digest) → refused.
- Discovery staging:
  - singleton selector;
  - next-step exposure replaces the previous group;
  - a hidden call in the same response → batch refused;
  - over 16 descriptors or 16 KiB → refused;
  - an empty catalog omits the selector.

## T05: barrels, docs and gate

The barrels re-export named symbols only (no `export *` of internals). The package README covers the subpaths, starting symbols and refusals.
