# AGF-05 | Serial tasks (PROPOSED)

**Dispatch prerequisites:** AGF-01, AGF-03 and AGF-04 joined (done 2026-12-05); readiness review (READY, READINESS-01) refreshed against the landed APIs in [SOURCE-MAP](SOURCE-MAP.md#refresh-at-the-landed-apis-coordinator-2026-12-05-integration-head-after-agf-01); commissioned by the Wave IV launch. Writes only under `packages/ai/models/`. Read [SOURCE-MAP](SOURCE-MAP.md), AGT §9b "Joint execution cases" and record §5 E1-A.

| Task | Writes only | Proof |
| --- | --- | --- |
| T01 composition and fixtures | `test/integration/agent-turn/fixtures.ts`, `tsconfig.agent-turn-test.json` (both globs; an absent `agent-turn.test.ts` is tolerated because the directory glob still matches), `package.json` (scripts) | `pnpm --filter @offscreen/agents build && pnpm --filter @offscreen/models build && pnpm --filter @offscreen/models typecheck:agent-turn` |
| T02 joint cases | `test/integration/agent-turn.test.ts` | `pnpm --filter @offscreen/models test:agent-turn` |
| T03 docs and gate | `README.md`, `CONTRACT.md` | Parent: all Models and Agents suites, `pnpm repo:module-graph`, scope diff |

## T02: joint cases

Each case asserts exact model POSTs, logical steps, tool attempts, effects and physical ordinals.

**Routes:**

- **Research with skill:** 4 requests, 4 attempts, 1 activation, 2 reads.
- **Editing with skill:** 4 requests, 3 attempts, 1 effect.
- **Stale-revision recovery:** the `error-json` result appears on the wire, then a re-read, and one commit.
- **Structured object terminal**, valid. The invalid case → `invalid-answer`.
- **Discovery stress:** no A-only effect after the switch to group B.
- **Same-response selector plus hidden call** → zero effects.
- **Early completion** in 1 request. **Hard stop** with no send.

**Failure and admission:**

- Unknown, malformed, duplicate or excess batch → zero effects.
- A revoked right → `denied`.
- A committed write whose acknowledgement is lost → `unknown` hold, with no re-execution.
- Cancellation at each boundary.
- A duplicate owner makes no sends.
- The second V4 fixture runs the same policy with no model-specific branch.
