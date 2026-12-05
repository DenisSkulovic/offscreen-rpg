# FND-D01 | Checkpoint 04: Story Play first consumer, and central decision C11

**Owner direction:** "continue". The owner did not answer the open question about profile use after revocation, so the central owner adopted the recommended working default as **C11**: a story keeps using the exact profile revision it adopted. The profile owner can still stop new adoptions, later revisions and copies, and a platform takedown still blocks use. Owner may override. Recorded in the convergence record, STO E1-PROFILES, AUTHZ-D02 and CAM E1.

**Proposed (central owner):** [FND FIRST-CONSUMER](../../../designs/open/foundation-integration/FIRST-CONSUMER.md). The consumer map is corrected to Story Play and attempts. It uses one Usage envelope per attempt: T0 after the Run is bound; Try again opens a new envelope; the cost display is the envelope maximum, zero in `synthetic_only`. W1 context profile: ≤ 256 KiB serialized, mandatory prompt and profile never truncated, notes ≤ 32 KiB per story enforced at publication validation, passages newest-first then outline; route ≥ 128k tokens; output ≤ 16k tokens. Start reconciliation uses a native Temporal Schedule. Delivery is complete-only with polling. Option C is justified for defense: W1 is a single step, so per-step durability buys nothing until W2. §9/§10 constraints unchanged; all gates held. CAM E1 §8 now has all counterpart rows confirmed.

**Evidence:** FND §9/§10 reread; design only; tests NOT RUN.

**Next:** independent defense of the critical-path set (CAM E1-FIRST-PLAYABLE, LIB E1-MANAGED, STO E1-PROFILES, FND FIRST-CONSUMER, DOM OWNERSHIP-MAP), then the owner's visual briefing and ratification.
