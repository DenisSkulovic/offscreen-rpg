# AGF-03 | Serial tasks (PROPOSED)

**Dispatch prerequisites:** AGF-02 joined, readiness review and a commission. Writes only under `packages/ai/agents/`. Read [SOURCE-MAP](SOURCE-MAP.md) and SKL §§4–8.

| Task | Writes only | Proof |
| --- | --- | --- |
| T01 parser and digest | `src/skills/{parse,bundle}.ts`, `test/unit/skills.test.mjs` (parser section) | `pnpm --filter @offscreen/agents build && pnpm --filter @offscreen/agents test` |
| T02 directory source and fixtures | `src/skills/source.ts`, `test/fixtures/skills/**`, tests (source section) | same |
| T03 skill tools | `src/skills/activation.ts`, tests (activation section) | same |
| T04 barrel, docs and gate | `src/composition/index.ts`, `README.md` | Parent: `build`, `typecheck`, `test`, `turn-closure`, `pnpm repo:module-graph`, scope diff |

## T01: parser and digest

The lone-surrogate check uses `/\p{Cs}/u` rather than `String.prototype.isWellFormed`, which the base `lib ES2023` does not type (readiness F07). The tsconfig is unchanged.


Profile acceptance and every refusal listed in SKL §4:

- BOM, NUL, bare CR, a directive or anchor, a merge key, a duplicate key, an unknown field, a non-string metadata value, `__proto__`;
- one byte over each ceiling;
- a disallowed path, extension or segment.

The digest is stable across file order. One changed byte changes it.

## T02: directory source and fixtures

The digest of the in-memory file set equals the digest of the directory source for both fixtures (record §5 E1-A case 3). Symlinks and special files are refused. Size and count are bounded before reading.

## T03: skill tools

- A singleton load is required: `load_skill_v1` plus a dependent read in the same batch is refused at preflight. AGT enforces this structurally with `SKILL_CONTROL_TOOLS` from AGF-02's `src/turn/control-tools.ts`. T03 names its bindings from the same constant, so there is one definition.
- A read of a non-active ref or a path outside the bundle → `not-available`.
- A repeated load → no-op acknowledgement with no second body.
- More than 2 active refs → refused.
- Inert `allowed-tools` never changes the exposed tools.

## T04: barrel, docs and gate

Named exports only. The README states the profile and refusals.
