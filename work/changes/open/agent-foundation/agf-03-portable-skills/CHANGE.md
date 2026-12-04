# AGF-03 | Portable bytes-based Agent Skills

**State:** PROPOSED. Source-dependent on AGF-02, which supplies the `./composition` barrel and `bindLocalTool`. Not Ready or commissioned. Group: [agent-foundation](../README.md).

**Authority:**

- [SKL E1](../../../../designs/open/agent-skills/E1-DRAFT.md) §§4–8 and its amendment.
- [Ratified record](../../../../designs/committee/foundation-wave-iv/portfolio-convergence.md) §1 (SKL row) and §3.3.

**One outcome.** A single parser entrypoint `prepareSkillBundle(directoryName, files: readonly {path, bytes}[])`:

- implements the strict E1 profile (SKL §4);
- uses `yaml@2.9.1` `parseDocument` with the exact options in SKL §4 and validates the AST without `toJS`;
- computes the `agent-skills-bundle-v1` SHA-256 digest (SKL §5).

Around it:

- A separate thin directory source (`source.ts`) reads only explicitly passed trusted fixture roots.
- Runtime resolution goes by `SkillRef {name, digest}` through an injected artifact source.
- `load_skill` and `read_skill_resource` are fixed trusted system tools built with `bindLocalTool`. They count against the shared attempts, and activation is reserved as pending and committed only at CTX commit.
- All of this is exported only through `./composition`, never through `./turn`.

**Fixtures.** The SKL specimens `evidence-review` and `scoped-revision` are copied byte-for-byte from `work/designs/open/agent-skills/specimens/skills/`.

**Scale:**

- 4 serial tasks, about 10 paths under `packages/ai/agents/`, plus a lockfile importer delta.
- One dependency added: `yaml@2.9.1` as an Agents runtime dependency. It is already resolved in `pnpm-lock.yaml` transitively, so no new package is fetched. The group custodian applies the delta under installation permission.

[Source map](SOURCE-MAP.md), [tasks](TASKS.md), [proof](PROOF.md).
