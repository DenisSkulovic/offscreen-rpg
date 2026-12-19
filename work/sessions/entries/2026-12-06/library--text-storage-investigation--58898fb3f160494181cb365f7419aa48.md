## Library | text storage investigation and ratification (STOR-INV-1)

**Owner input.** The owner sent an urgent Wave V intervention reopening physical text storage and versioning (LIB-E2-D2, DOM-E2-D3).

- **Immediate containment:**
  - hold WVW-07/08/09 body work;
  - do not retire `@offscreen/text-versioning`;
  - preserve all completed work and evidence.
- **Investigation:** independent and research-first, comparing:
  - (A) PostgreSQL full bodies;
  - (B) Text Versioning v2;
  - (C) Git-backed storage;
  - (D) maintained delta or compression;
  - (E) hybrids.
- **Workload study and failure analysis:** required, with measured and projected results kept apart.
- **Authority:** "I do not authorize a predetermined replacement, production activation, paid provider calls, destructive operations or construction of an unratified solution." The owner also said not to be asked to choose a technology before the investigation was complete.

**Investigation outcome (agent work, evidence at the links).** [STOR-INV-1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--domain-capabilities/document-collections/STORAGE-INVESTIGATION.md), lab in `designs/open/library/specimens/storage-lab/`.

- **Measured on PostgreSQL 18.7 with identical, non-repeating traces:**

  | Design                                     | Storage vs logical | WAL vs logical |
  | ------------------------------------------ | ------------------ | -------------- |
  | Constructed Wave V (per-body search index) | 2.8–4.8× **above** | 6.5–10.6×      |
  | Proposed scope-local zstd delta chains     | 4.0–73× below      | 0.014–0.27×    |

- **Projected** at 10,000 stories: 133 TB (constructed), 32.6 TB (lz4 full bodies), 2.19 TB (chains), 1.85 TB (Git).
- Git was rejected as a second system of record.
- **zstd parameters:** zstd deltas need the window sized to base + target at level 9. The format is verified with the reference zstd 1.5.4 CLI.

**Reviews.** Three independent reviews: two DEFENDED WITH CHANGES, then one CONFIRMED WITH CHANGES.

- Every finding was corrected in place. That covers:
  - hot-copy erasure;
  - the base lock and full-frame fallback;
  - K = 16 bounded erasure;
  - the like-for-like projection;
  - stored values as upper bounds;
  - the content scope lock (shared for writers, exclusive for erasure);
  - digest-ordered locks for multi-row writers;
  - one transaction per scope in fan-out.
- The Wave VI design coordinator (session offscreen-rpg-54) independently agreed the contract points. It also corrected the erasure order so the advisory lock comes before the domain rows.

**Owner decision (2026-12-06), against `baab6829d`.** "I approve the proposed directions STOR-D1, STOR-D2, P-1 and synchronous transactional erasure."

- **Preserve:** all product, historical-fidelity, authorization, transactional-publication, financial-custody and erasure guarantees.
- **Asked for:**
  - complete the focused confirmation;
  - record the ratification;
  - reconcile the canonical designs in place;
  - prepare one implementation-ready Change (Text Versioning renewal, Collections storage and search, the additive migration, the STOR-Q1–Q4 requirements), retaining STOR-Q5;
  - coordinate WVW-07/08/09 with the Wave VI coordinator;
  - reconcile the historical search budget with the aggregate grep deadline.
- **Priorities and limits:** prioritize rapid construction readiness, and do not reopen settled alternatives. This authorizes design closure and implementation planning, not construction, production migrations or integration.

**Actions.** Commits on main:

- `4db8fbffc`: hold.
- `7b3793007`, `60f06ea7c`, `80369bed7`, `a299eaaca`, `baab6829d`: the record and its review corrections.
- `068953106`:
  - the ratification recorded;
  - LIB, DOM, RET and Workspace E2 and the committee records reconciled;
  - the [WVW-10](../../../archive/2026-12/other/2026-12-10--domain-capabilities/implementation/wvw-10-text-storage/ISSUE.md) packet (T01–T07, PROOF G01–G04; wiki change-guard plan ok);
  - the historical search budget folded into the existing 64 MiB bounds, the 5 s grep deadline and the 10 s ranked-search budget, using the existing `incomplete` channels.
- No product source changed. No native test ran for WVW-10.

**Readiness.** The WVW-10 readiness review returned NOT READY (silent miss from a head-check race, undefined adoption failure, unanchored storage fixture). The corrections landed at `3e4949b20`. The narrow re-review returned READY WITH CORRECTIONS with no Critical or High issue; its Medium corrections landed next:

- the `authorize` lock rule under REPEATABLE READ;
- 40001 detection on the wrapped Drizzle error;
- a bounded adoption-indexing cap;
- migration transaction and rolling-guard notes;
- a ranked-search wall-clock deadline.

The lock-order notes from the Wave VI coordinator landed at `7e55f10ed`. Its amendments landed at `3729c7ec8` and `de4dc6d37` (WVW-07 grep in one REPEATABLE READ snapshot).

**Next.**

- Owner answer to OD-W10-1: large historical adoptions are searched on demand, instead of eager indexing under the source root lock.
- Owner commission of WVW-10.
- The independent review of the Wave VI amendments (running in the coordinator's session).
- The body-work hold stays until WVW-10 joins and those amendments are reviewed.
- Do not reopen Git, lz4 or Text Versioning v2 without materially contradictory evidence.
