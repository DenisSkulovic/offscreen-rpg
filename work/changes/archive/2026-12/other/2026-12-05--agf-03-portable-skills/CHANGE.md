# AGF-03 | Portable bytes-based Agent Skills

**State:** DONE at source scope 2026-12-05 (Wave IV commission). Source on `change/agf-03-portable-skills`; agents tests 78/78, typecheck, turn-closure PASS; native and Workflow bundle NOT RUN; independent source acceptance rides the E1-A joint review.

**Authority:**

- [SKL E1](../../../../../designs/open/agent-skills/E1-DRAFT.md) §§4–8 and its amendment.
- [Ratified record](../../../../../designs/committee/foundation-wave-iv/portfolio-convergence.md) §1 (SKL row) and §3.3.

**One outcome.** A single parser entrypoint `prepareSkillBundle(directoryName, files: readonly {path, bytes}[])`:

- implements the strict E1 profile (SKL §4);
- uses `yaml@2.9.1` `parseDocument` with the exact options in SKL §4 and validates the AST without `toJS`;
- computes the `agent-skills-bundle-v1` SHA-256 digest (SKL §5).

Around it:

- A separate thin directory source (`source.ts`) reads only explicitly passed trusted fixture roots.
- Runtime resolution goes by `SkillRef {name, digest}` through an injected artifact source.
- `load_skill_v1` and `read_skill_resource_v1` are fixed trusted system tools built with `bindLocalTool`. They count against the shared attempts, and activation is reserved as pending and committed only at CTX commit.
- All of this is exported only through `./composition`, never through `./turn`.

**Fixtures.** The SKL specimens `evidence-review` and `scoped-revision` are copied byte-for-byte from `work/designs/open/agent-skills/specimens/skills/`.

**Scale:**

- 4 serial tasks, about 10 paths under `packages/ai/agents/`. No manifest or lockfile edit.
- Uses `yaml@2.9.1`, already applied by the custodian at `a9805fd50`.

[Source map](SOURCE-MAP.md), [tasks](TASKS.md), [proof](PROOF.md).
