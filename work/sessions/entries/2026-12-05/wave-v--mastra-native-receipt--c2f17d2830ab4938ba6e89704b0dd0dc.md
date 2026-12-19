# Wave V | Mastra native receipt and comparative recommendation (2026-12-05, Claude Code)

## Owner direction

The owner commissioned a bounded, hands-on experiment. The question is whether Mastra could replace substantial existing or planned AI infrastructure, so that we avoid reinventing solved problems.

The owner also set these terms:

- Do not defend existing source because of sunk cost.
- Challenge Mastra itself.
- Treat Knowledge (alpha) separately.
- Repair specimen-local defects only.
- Change no production code, dependencies or contracts.
- Make no paid calls.
- Do not commit or push without a later instruction.
- No adoption, simplification or ratification. The owner decides after reviewing.

## Evidence

**Baseline:** `main` at `9be9e8fd0`. The owner's ChatGPT handoff files were left uncommitted and preserved.

**Fix to `run.sh`:** npm userconfig and globalconfig both pointed at `/dev/null`, which npm rejects as double-loading. They now use two distinct empty files.

**Clean isolated install:**

- `@mastra/core@1.82.0`, `ai@7.0.183`, `zod@4.6.7`
- Lockfile `142dfdf9…`, reproduced across two installs
- Node 24.19.0

**Results: 12/12 PASS.** The four original cases passed unmodified. I added eight discriminators in `specimen-extended.mjs`:

1. Concurrency custody
2. Minimal custom filesystem provider
3. Index freshness
4. Knowledge history and pins in real requests
5. Native delegation
6. Physical sends / dispatch wrapper / processor gate
7. Cancellation and host-bound scope
8. Durable suspend/resume

**Errors during extension** were my own specimen programming errors, not Mastra defects:

- Path semantics on unmounted filesystems.
- Schema introspection.
- The pin `audience` field.
- Reading the durable stream.

**NOT RUN:**

- Durable crash recovery
- Temporal or Inngest
- PostgreSQL-backed Mastra storage
- Real `@mastra/memory`
- Funded wire calls
- Multi-process write races
- Skills execution

**Artifacts:** [FINDINGS](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--domain-capabilities/walkthroughs/prototypes/mastra-reuse/FINDINGS.md) and the receipt with its lockfile under `specimens/mastra-reuse/receipt/`.

## Key observations

**File tools work.** Mastra's Workspace tools handled every writer interaction natively, including over a ~60-line custom `WorkspaceFilesystem` with a read-only mount.

**But they have no guarantee seam:**

- No expected-stamp or effect key on `writeFile`.
- Refusals come back as strings.
- Stale-write and read-before-write checks are mtime-based and in-process.

**Freshness and history gaps:**

- The BM25 index is not updated by tool writes, renames or deletes.
- Knowledge has no historical-version read and no multi-document edition.
- Pins are memoized per turn and require Memory.

**Delegation defaults:**

- The child receives the parent's instructions and user message unless `messageFilter` removes them.
- The parent model can inject child instructions through the delegation tool input.

**Provider sends and dispatch control:**

- `maxRetries: 0` alone still produced two physical sends after a transient 503, because of the default error processor. Locked configuration produced one.
- A model-object wrapper is an exact dispatch choke point.

**Durability, cancellation and maturity:**

- Durable agents are beta. Their docs say recovery can resend LLM calls and re-execute tools.
- An abort during a write records the effect with `finishReason: aborted`; there is no applied-vs-unknown distinction.
- Telemetry (PostHog) is opt-out.
- Release pace: 211 stable releases in about 10.5 months.

## Decision state

**Proposed (agent recommendation, not owner approval):** direction C′.

- Keep the accepted AGT core and the candidate owners WSP, LIB, RET and Delegation.
- Do not reopen the ratified framework decision. This experiment adds evidence for it.
- Align the model-facing file-tool vocabulary to the conventional Mastra/Claude-Code shape: `read_file` offset/limit, `edit_file` old_string/new_string/replace_all, `write_file` overwrite, `list_files`, `grep`.
- That alignment is a **simplification proposal** pending owner approval under the 2026-12-05 simplification authority.

**Open:** direction B, Mastra Workspace tools over a WSP provider, is recorded as the credible alternative for the WSP construction decision. It would need native proof of PostgreSQL stamp-CAS and effect identity through a per-call provider.

## Next handoff

The owner should review FINDINGS §4–6.

- **If C′ vocabulary is approved:** the central owner routes it to WSP and RET.
- **If B is preferred:** commission one native PostgreSQL specimen for the per-call provider.

Do not modify peer dossiers from this entry.

The central walkthroughs `README.md` still says "Native tests NOT RUN by author". The central owner may update it.

Nothing is committed.
