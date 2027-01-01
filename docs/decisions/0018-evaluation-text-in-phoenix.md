# 0018 | Keep the full text of evaluation runs, and of nothing else, in the development Phoenix

- **Status:** Accepted
- **Date:** 2027-01-01
- **Scope:** Architecture
- **Decided by:** Owner

## Context

[Record 0013](0013-opentelemetry.md) sends agent traces to Phoenix through a tracer that carries metadata only. Phoenix stays, and the Storyteller's attempts are to be connected to it. The [work on measuring changes to the Storyteller](https://github.com/DenisSkulovic/offscreen-rpg/issues/762) adds evaluation runs: runs on a premise invented for the purpose, with no participant, by a scripted or a real model. Whoever judges such a run has to read what the agent read and wrote, and compare it with the run before.

The rule that no model input or output enters telemetry protects participants. Full text could be inspected only for runs without a real model. This record widens what may reach Phoenix for evaluation runs alone; everything else in 0013 holds, its consequence on inspecting real prompts included.

## Decision drivers

- **Privacy of participants.** No text of a real story enters telemetry ([invariants of privacy](../system/privacy-and-data-lifecycle.md#invariants)).
- **Agent observability.** A developer can see what an attempt did and why it ended as it did ([telemetry](../system/observability-and-operability.md#telemetry)).
- **Erasure reaches every copy.** A store with no record of reads and no erasure holds nothing that a participant could ask to have erased ([erasure](../system/privacy-and-data-lifecycle.md#erasure)).

## Considered options

1. **Metadata only, for every run.**
   - Privacy: one rule without an exception.
   - Observability: Phoenix shows that a case failed and not what was written. The text has to be read elsewhere and matched by hand.
   - Erasure: nothing to erase.
2. **The full text of evaluation runs, and of nothing else.**
   - Privacy: no participant's text is involved. The kind of a run now decides what may be sent, so a run has to be known as an evaluation run.
   - Observability: text, verdict and comparison stand in one place.
   - Erasure: nothing of a participant is there.
3. **The full text of every run in development.**
   - Privacy: a real story played in development would leave its text in Phoenix.
   - Observability: the most complete.
   - Erasure: needs an audit of each read and a way to erase, which Phoenix does not have here.

## Decision

We will keep the full text of evaluation runs in the development Phoenix, also when a real model wrote it, and keep the text of every real story out of it.

## Consequences

- An evaluation run can be read and compared with another in one place.
- Evaluation runs and runs of the developed product have to stay apart in Phoenix, because they differ in what they may hold.
- A premise copied from a real story makes a run no evaluation run; its cases have to be invented.
- The cases, texts and marks of a recorded evaluation run do not go by age, as its traces do. The developer deletes them.

## Revisit when

- Somebody other than the developer of the checkout can read that Phoenix.
- A question about quality can be answered only from the text of real stories.

## Realized in

- [Privacy and data lifecycle: invariants](../system/privacy-and-data-lifecycle.md#invariants)
- [Observability and operability: telemetry](../system/observability-and-operability.md#telemetry)
- [Telemetry](../architecture/concepts/telemetry.md)
- [Development Phoenix requirements](../../infra/platform/observability/phoenix/REQUIREMENTS.md)
