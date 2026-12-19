# Wave V | Integrated miniature Storyteller comparison executed (2026-12-05, Claude Code)

## Owner direction

The owner approved this scope (relayed through a ChatGPT review):

- D0 first, then D1. D2 only if a concrete gap appears. D3 not commissioned.
- Test both native Mastra delegation and an ordinary child tool; prefer the native one if it is sufficient.
- `node:sqlite`. No PostgreSQL and no storage abstraction.

Constraints:

- Smallest recognizable implementations.
- The 1.2–1.8k-line estimate is a concern, not a target.
- Do not hide recovery infrastructure in shared code; count it separately.
- Real process termination with independently persisted evidence.
- Safe handling of ambiguity, not impossible recovery.
- Challenge existing mechanisms as hard as Mastra.
- No production changes, adoption, ratification, paid calls, commit or push.

## Evidence

**Specimen location:** `work/designs/committee/domain-wave-v/walkthroughs/specimens/mastra-reuse/integrated/`

**Fresh isolated install:**

- `@mastra/core@1.82.0`, `ai@7.0.183`, `zod@4.6.7`, `@temporalio/*@1.24.0`.
- Lockfile `a4b42ebf…`.
- The repository-pinned Temporal CLI 1.10.1, digest-checked, loopback only.

**Result: 45/45 PASS.**

- D0: 33, which is T1–T8 plus R1–R3 for B, A-tool and A-native.
- D1: 12, with SIGKILLed Temporal workers replaced by new worker processes.

**Specimen and integration errors found and fixed during the run:**

- The network tripwire tried to re-export a global.
- Mastra's hook `toolCallId` lives at `context.toolCallId`.
- Mastra requires a re-read after a refused edit, so the script now includes one.

**Not run:**

- D2 and D3.
- PostgreSQL, a real provider, streaming.
- A zombie worker.
- Multi-turn missions and context pressure.

## Findings (measured)

**Application code per variant: about 290 lines.**

| Part                                     | Lines  |
| ---------------------------------------- | ------ |
| Product, shared                          | 90     |
| **Recovery, shared, counted separately** | **63** |
| Host                                     | 34     |
| D1 workflow and worker                   | 37     |
| A: Mastra integration                    | 73     |
| B: direct AI SDK                         | 70     |

**Dependencies:** B has 10 packages (29 MB); A has 145 (177 MB).

**Recovery is framework-agnostic.** Recovery code at the model and write-tool boundaries worked unchanged for both frameworks. Each native loop replays from the journal by sequence number, including through delegation.

**A whole-run Temporal Activity met R1–R3.** Per-step Activities were not needed for the tested outcomes.

**Native Mastra delegation needed two overrides:**

- `messageFilter`.
- `onDelegationStart` returning `modifiedInstructions: ''`. This is typed but missing from the bundled docs, and works only because `''` is falsy.

**Mount-relative path display:** `CompositeFilesystem` shows Workbench files under Library-looking paths.

## Decision state

**Proposed (agent; requires owner approval):**

1. Evaluate replacing the custom turn core and per-step Activity granularity with a framework-native loop, a two-boundary journal and one Activity per mission. First check each accepted capability the specimen omitted: tool groups, context caps, multi-turn history, object terminal, limits.
2. Prefer the direct AI SDK over Mastra for now, while adopting Mastra's tool conventions.

**Open risks:**

- Detecting replay divergence.
- Zombie-worker fencing.
- Context drift after replay.
- Reconciliation of held missions is not built.

## Next handoff

The owner reviews [RESULTS](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--domain-capabilities/walkthroughs/prototypes/mastra-reuse/integrated/RESULTS.md) §5–7 and decides whether to commission:

- (a) a capability-by-capability necessity review of `packages/ai/agents` against this baseline;
- (b) zombie and divergence discriminators.

Nothing is committed.
