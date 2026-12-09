# AEH-D02 | Independent design review, pass 02 (focused confirmation)

**Verdict: DEFENDED.** The corrections to the pass-01 findings are confirmed at revision `461e1d125e71ed8e6da32241780dc4eea3a33ddc`.

- **Date and reviewer:** 2026-12-09. Independent reviewer (ChatGPT, read-only GitHub). Persisted by the local custodian from the owner-relayed disposition. The reviewer's full confirmation text was not supplied to the custodian; this record keeps the verdict and the binding conditions as relayed.
- **Owner ratification:** D1–D7 are ratified as written at `461e1d125`, subject to the implementation and qualification constraints below. Paid comparative evaluation is **not** authorized, and neither is any remote branch-protection change. No product code is commissioned.

## Mandatory implementation refinements (binding on AEH-D02-01)

- **A. Protect the complete acceptance-control surface.** That includes the relevant `package.json` script definitions and configuration dependencies, without prohibiting unrelated `package.json` edits. Show that changing the command, thresholds, suppressions, file exclusions or enforcement configuration cannot silently manufacture a passing integration.
- **B. Do not overwrite intended controls when qualifying an authorized tooling Change.** Use the existing isolated candidate and the locked integration mechanism. Distinguish ordinary product Changes from authorized control changes, and preserve unrelated work and integration custody.
- **C. Specify and qualify how the target revision is resolved in CI, hooks and joins.** Distinguish preventive local enforcement from post-push detection. Make no claim of absolute bypass prevention without remote branch protection.

## Qualification required before activation

- **The gate** is checked against: inherited debt, new violations, complexity growth that keeps the same violation count, attempted re-baselining, control modification, legitimate authorized control evolution, and target revision handling.
- **Protected controls** are checked across the supported clients.
- **Instruction loading:** actual instruction loading, task routes and the context a delegated worker receives.
- **Links and authority** are reconciled across the whole migration.
- **Behavior:** one small provider-free specimen shows an agent consolidating unnecessary machinery instead of adding a workaround.
- **Guarantees:** safety, financial, permission, durability, Git and lifecycle guarantees are preserved.
- **Footprint:** before/after harness footprint, with measured results kept separate from estimates.

Successful recall of an instruction is not evidence of engineering behavior.
