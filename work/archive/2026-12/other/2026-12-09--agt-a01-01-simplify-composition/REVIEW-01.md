# AGT-A01-01 | Focused corrective review 01

Verdict: REVISE.
Candidate: `d8165502f1b3a06435ceea8850134f21c21cf7b9`
Baseline: `c359f5b92010e4893e3f38dfdd6b3d80ea34ffd1`
Reviewed main: `efa7264d21756d60411ad7c61bdb3bc02adb0885`
Reviewer: ChatGPT
Date: 2026-12-09

The architectural replacement, shared construction, consumer verification and pre-funding retry check are accepted in principle. No redesign.

## H01 | Actual execution policy identity

In `writing/composition-digest.ts`, `currentDigest` binds only the definition's two ceilings, not the actual writer execution policy.

- Include the existing effective policy values in the composition fingerprint: `WRITER_POLICY`, `WRITER_EXECUTION`, the context ceilings and the workspace tool configuration.
- Keep the existing route and financial contracts. Do not introduce a registry or duplicate policy declarations.
- Preserve the legacy digest algorithm, but strengthen its frozen baseline check to cover the applicable effective policy as well.
- Prove that a changed actual limit, without a manually changed version label, refuses execution.

## H02 | Legacy implementation identity

The current digest binds `MASTRA_TOOL_VERSION`; `toolsFingerprint`, used by legacy verification, does not.

- Include the actual pinned implementation identity in the frozen legacy fingerprint, alongside the effective policy from H01. A dependency upgrade that leaves model-visible schemas unchanged must not silently satisfy the old implementation identity.
- Use independently established baseline values. Never dynamically bless the running implementation.
- Close the small historical evidence gap at `0a8a33b4c` by comparing the relevant source and dependency pins with adjacent verified revisions. Do not repeat the entire historical investigation.

## Other corrections

- **M01.** `getOrCreateWriter` throws `AuthorityDenied` on a known composition mismatch, and `attempt.workflow.ts` then maps a failed write Activity to `unknown`. Return a truthful no-effect refusal for this explicit pre-invocation mismatch. Preserve conservative recovery for genuinely lost or uncertain Activity results.
- **M02.** Record the retry quote/status inconsistency for Story Play's owner. Do not broaden this Change into UI work.
- **L01.** Evict a rejected `admissionDefinitions` promise, so that a transient construction failure does not poison the process indefinitely.

## Proof and integration

- Add focused witnesses for H01 and H02. Exercise the composition rejection through `generateStep` as well as `invokeTool` and `seal`. Establish zero dispatch and zero tool effects.
- Refresh main. It contains concurrent changes to `attempts.test.ts`, `eslint-suppressions.json` and the engineering instructions; preserve them.
- Keep the legacy path only while pre-A01 admissions remain eligible for execution, and document that removal condition.
- Retain the native delegation probe's existing safety pins. Its requalification belongs to the delegation owner; do not silently loosen them.
- No broad refactoring, new dependencies, deployment, data migration, paid calls or repairs of inherited test failures.
- Publish the corrected candidate for focused confirmation. Do not join yet.
