# AGF-04 | Source map

Observed at `main` `083c20c13`. Rows marked *(AGF-02)* or *(AGF-03)* are planned postconditions of those Changes.

| Anchor | Fact | Planned delta |
| --- | --- | --- |
| `src/turn/ports.ts` *(AGF-02)* | Record §3.2 types | Consumed |
| `src/turn/index.ts` *(AGF-02)* | `./turn` barrel | Add `runTurn` and the limit/outcome types |
| `src/context/*` *(AGF-02)*, `src/composition/{manifest,discovery}.ts` *(AGF-02)* | Pure assembly, manifest, staging | Consumed |
| `src/skills/activation.ts` *(AGF-03)* | Singleton/dependency predicate | Not imported. Preflight uses `SKILL_CONTROL_TOOLS` from AGF-02's `src/turn/control-tools.ts` (readiness F10), and refuses a batch combining `load_skill_v1` with any other call. |
| `src/policy/limits.ts` (legacy) | Mission limits | **Unchanged.** It is not reused as a universal interface (AGT §2). |
| new `src/turn/{run-turn,limits,outcome}.ts` | — | AGT §6 algorithm and §6a codes |
| new `test/unit/turn-core.test.mjs`, `test/fixtures/scripted-ports.mjs` | — | Deterministic scripted `generateStep`/`invokeTool`, fake `now`, controllable `isCancelled` |
