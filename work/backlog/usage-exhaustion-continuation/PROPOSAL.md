# Usage exhaustion: durable pause and continuation | deferred design proposal

**Standing:** owner product direction recorded 2026-12-07; deferred Design, not selected for implementation. No queue change or activation authority. Coordinate Usage, Entitlements, durable execution, Story Play and product UI when selected.

## Product intent

Usage is a shared account resource across stories and other eligible AI activities, not a per-story allowance. Keep permitted actions and non-spending functionality available when renewable usage is exhausted. Accept a valid intent durably; proceed with safe non-spending steps; pause before any new funded operation or effect that cannot be admitted. Display actual progress and an honest waiting-for-usage state. Resume automatically when sufficient applicable allowance becomes available, without requiring the user to resubmit. Provide an honest reset estimate only where the actual rules and current facts justify it. This is not a promise of availability at a particular instant.

## Safety and design questions

This does not bypass permission, resource state, account/payer, concurrency, consent, route, quote, financial, or incident gates. Nonrenewing caps, administrative holds, unresolved effects and revoked authority have separate dispositions; never advertise them as time-based resets. No spend, physical reservation or provider send on unavailable headroom; existing obligations remain held until conclusively resolved. Preserve current committed progress and exact custody. Revalidate current authority, intent freshness, quotes/consent, task identity and sufficient headroom at resume. Prevent duplicate execution/backlog, bound pending intent and resource costs, provide cancellation and meaningful status; settle exact scheduling, expiry, fairness and user control at design time. Evaluate native durable waits in the existing Temporal ownership before new infrastructure. Do not equate renewable customer quota with supplier safety ceilings.

## Activation

High product relevance; deferred because the current Wave VI first-playable contract rejects insufficient funding or records an opening block, and current USG E2 investigates financial concurrency, not queued product intent. Explicit owner launch after current financial and durable execution boundaries are established. Reconcile all affected product and technical contracts in place, including the first spending gate, status UX and auto-resumption. No speculative queue implementation or changes to current T0/T1/T2 or funded activation gates now.
