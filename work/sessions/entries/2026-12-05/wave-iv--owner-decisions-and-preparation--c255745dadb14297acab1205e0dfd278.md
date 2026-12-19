# Wave IV | Owner decisions D1–D4 and final preparation

**Standing:** central custodian, 2026-12-05, from `main` `411babf41`. Preparation only; construction held until Wave III closes.

## Delivered

- D1–D4 recorded in [OWNER-ACCEPTANCE](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/BASELINE-APPROVAL.md#owner-decisions-d1d4-2026-12-05), with record §13.4 ordering corrected (AGF-00 after AGF-02 joined) and §13.5 marked decided.
- [Inference](../../../../docs/technical/platform/inference.md#c01-obligations-carried-from-the-retired-pre-sdk-utilities-owner-d2-2026-12-05): the five C01 obligations of the retired Models utilities, with pinned regression cases at `411babf41`.
- AGF-00 updated with the D3 corrections:
  - usage checks across surviving source, tests, configuration and tooling;
  - Zod moved to Models devDependencies;
  - restrictive Models exports (`./package.json` only);
  - clean `dist/`;
  - export-boundary probes and `pnpm lint:web:negatives` in the join gate.
- AGF-01 source map refreshed against the landed `executeGeneration`.
  - Finding: its counters are call-local, so it cannot host several steps.
  - Resolution: the sibling entries `openProposalLane` and `stepOperation` over the same port contract, with caps and ordinals in the port record (`bindStep`).
  - F01/F02 re-check brief in PROOF.
- Group README: integration-merge plan, waiting for the final Wave III `main` and its native lock regeneration.

## Wave III coordination (from the Wave III coordinator session)

- LLM-D01-01 independent source acceptance is planned in the current Wave III pass and not yet recorded. L-G01 gates streaming only.
- USG-D01-01 (pending an owner G04 decision) will rewrite `pnpm-lock.yaml` once more. Wait for the final receipt and SHA.

## Remaining launch prerequisites

- Wave III final receipt and `main` SHA.
- LLM-D01-01 acceptance.
- The `main` merge with native lock regeneration.
- F01/F02 re-check.
- AGF-00 readiness check at the AGF-02 boundary.
- The coordinated commission.

## Addendum: Wave III final (same day)

- The Wave III coordinator reports Wave III final on `main` `68235c758`.
  - LLM-D01-01 complete generation is ACCEPT WITH CONDITIONS, with no High findings. EG-1 holds; AGF-01 owns the five conditions, now written into its CHANGE, TASKS and re-check brief.
  - Streaming is not accepted.
- Rehearsed merging `68235c758` into `implementation/agent-foundation`, with offline native lock regeneration, in a disposable worktree that was then removed.
  - The delta matches the reviewed `a9805fd50` set, plus one in-range dedupe (`nanoid@3.3.19` → already-locked `3.3.20`).
  - The integration branch was not modified: the custodian merge waits for the commission.
