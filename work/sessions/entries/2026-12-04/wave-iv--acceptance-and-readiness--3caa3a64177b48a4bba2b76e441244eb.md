# Wave IV | Final acceptance, tooling and combined readiness

**Standing:** central custodian, 2026-12-04, from `main` `69587857c`.

**Owner input:**

- Final acceptance of E1-B and exact-Run ownership.
- Scoped tooling permission: the host Temporal CLI install and the exact reviewed pnpm delta.
- One combined independent readiness review.
- A construction organization and briefing.
- No dispatch, server, provider call or C01/H01/H02 release.

## Delivered

**Acceptance record** `e4157ef74`: [OWNER-ACCEPTANCE](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/BASELINE-APPROVAL.md#final-acceptance-of-e1-b-owner-2026-12-04), record §5/§12.3, `agent-core` promotion and AGT/backlog standing.

**EG-2 holds:**

- Temporal CLI 1.10.1 installed at `~/.local/opt/temporal-cli-1.10.1/temporal`.
- The archive and the release `checksums.txt` were verified before extraction.
- Binary `sha256:960afddde142595ea4bf6c74f0213b4634a4ef2ef8778c2e930af2cce30d7c8a`.
- The version was confirmed inside `unshare --net` with `env -i`. No server was started.

**EG-3 holds:** custodian commit `a9805fd50` on the new, pushed `implementation/agent-foundation` (cut from `e4157ef74`; linked worktree `offscreen-rpg-agent-foundation`).

- The only new locked version is `@temporalio/testing@1.24.0`.
- Two in-range dedupes go to already-locked versions.
- Unchanged `main` re-resolves to the same lockfile (verified in a disposable worktree, since removed).
- Existing suites pass. The module graph adds only the reviewed edge.

**Packet custody** `d278c71ad`: lockfile collisions are removed from the Changes, and the LLM merge route is recorded (`main` merge only).

**Combined readiness:** [readiness 01](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/implementation/reviews/plan-review-01.md), an independent fresh-context review.

- Two Highs (F01 native-call injection, F02 durable step entry) were corrected in plan per record §2.3/§2.4, with a focused re-check at the AGF-01 EG-1 refresh.
- Thirteen Medium/Low findings were corrected in packet text.

**Standing:**

| Change         | Standing                                                                                 |
| -------------- | ---------------------------------------------------------------------------------------- |
| AGF-02         | READY                                                                                    |
| AGF-03, AGF-04 | READY, gated on AGF-02                                                                   |
| AGF-05         | READY, gated on AGF-01, AGF-03, AGF-04                                                   |
| AGF-01         | PROPOSED, gated on EG-1 (LLM-D01-01 streaming ratification and commission still pending) |
| AGF-06         | PROPOSED, gated on AGF-05, `stepOperation` and an execution commission                   |

**Evidence and limits:** no AGF source, test, bundle or server run. The baseline `module-graph` failure on `main` (unresolved `scripts/repo-tools` imports) is pre-existing and unowned here.

## Next

1. Owner commission for AGF-02, optionally including dependency-gated AGF-03/AGF-04.
2. The LLM-D01 streaming decision, toward EG-1.
3. Later, AGF-05, then AGF-06 with one consolidated native execution permission.

**Custody note.** A concurrent DEV-D01-05 session in the same primary checkout staged broadly. It committed this episode's readiness corrections inside its own commits `c64a2509d` (READINESS-01, all AGF packet corrections, record §2.4 row) and `f4a626446` (register and CHANGE standing lines). The content is exactly this episode's. Published history was not rewritten.
