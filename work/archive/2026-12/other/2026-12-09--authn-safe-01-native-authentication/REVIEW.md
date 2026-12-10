# AUTHN-SAFE-01 | independent built-result review

Repository: DenisSkulovic/offscreen-rpg
Integration target: main
Reviewer: ChatGPT (independent planner-reviewer)
Date: 2026-12-10

Review 01 verdict REVISE on `d6b838983`; focused confirmation ACCEPT on `48bf369ab`. Both verdicts are recorded as received.

## Review 01 | REVISE

Verdict: REVISE.

Reviewed candidate: `d6b838983beccae5374e30ca29d517e9d91be1d2`.
Observed main: `edc476c3971840be633732e9d305faef43068a82`.

The architectural direction, native SDK mechanisms, production footprint and dependency patch scope are accepted. Do not redesign them.

Complete one coordinated correction pass.

### H01 — Verification resource ownership

In `tools/api-integration/test/auth-native.integration.ts`, setup refuses existing game_migrate/game_runtime roles, but teardown drops both roles unconditionally.

Track resources successfully created by this invocation. Cleanup only those resources, including after partial setup failure. Never drop a pre-existing role or database.

Prove the failed-preflight negative and partial-setup cleanup. Use a disposable instance only.

No reusable resource manager, new service harness or generic lifecycle abstraction.

### H02 — Missing native failure proof

Extend existing fixtures and cases to establish:

- Session insertion failure after successful atomic user/account provisioning. No authenticated success; the identity remains; subsequent sign-in resolves that same identity.
- Ineffective deletion without an exception, e.g. a trigger suppressing the session deletion. Sign-out must refuse success and preserve the browser credential.
- Session lookup failure during sign-out. No successful revocation response or cookie clearing.
- Repeated and concurrent sign-out, preserving another valid session of the same user.

Reuse the existing PostgreSQL triggers, helpers and native test suite where practical.

Do not alter accepted logout semantics or add a new revocation mechanism unless a focused negative demonstrates an actual defect.

### H03 — Rate-limit contention

The existing suite clears rate_limit before sign-in and never establishes the commissioned cross-replica rate-limit guarantee.

Using two API instances over the same disposable database, prove the special sign-in limit of 3/10 s and the configured default 60/60 s policy.

Use isolated client-address/path scopes, concurrent bursts and explicit 429 and admitted-count assertions. Verify native storage behavior without adding custom limiter code.

### H04 — SDK transition proof

The schema comparison does not establish existing persisted identity/session compatibility.

Produce one small synthetic compatibility specimen using the actual previous 1.7.5 SDK, its native identity/account/session formats and the existing schema.

Demonstrate that 1.7.30 accepts the existing valid session cookie, resolves the same local identity and handles the existing stored account credentials.

Do not add another production dependency version, dual-version application logic or a permanent compatibility framework. A bounded disposable specimen is sufficient.

### Additional focused corrections

- Concurrent provisioning: require at least one successful authentication, not merely `ids.size <= 1`.
- Extend provider settlement/disconnect evidence using the existing shutdown proof.
- Extend privacy capture to actual native provider failure/invalid-response paths with synthetic sentinels. Check response, redirect and process output.
- Establish actual telemetry non-transmission, not just configuration validation. Avoid real external traffic.
- Run the commissioned Authn Web typecheck and tests.
- Preserve the existing narrow callback-header validation. Better Call's Node response adapter has an internally caught header-setter failure path; avoid claiming all possible transport exceptions reach sendProblem. No speculative SDK patch.
- Refresh the provider-stall proof after final source formatting.
- Record the inherited DB journal failure with exact baseline evidence. Do not repair unrelated DB code.
- Record all 16 commissioned proof properties and their actual disposition in the existing Change record. Do not invent a separate proof registry.

Keep changes proportionate. Reuse the current 754-line native suite; do not add another large harness. Consolidate redundant test code where touched.

Refresh main, reconcile actual drift, run affected focused proof and check:structure, and publish the corrected candidate.

Return the revised SHA and a concise receipt mapped to H01–H04 and the additional findings.

Do not join main before focused independent confirmation.

No real OAuth, public exposure, deployment, protected data or foreign infrastructure mutation.

## Focused confirmation | ACCEPT

Accepted candidate: `48bf369ab3c29f448fdb486257a8cb9ae4972201`, branch `change/authn-safe-01-r1`. Verified main: `edc476c3971840be633732e9d305faef43068a82`.

H01–H04 are resolved and the additional findings are satisfactorily addressed. The production implementation, patch and lockfile are unchanged from the previously reviewed candidate. No further substantive review or architectural work is required.

Closure corrections required before the join:

1. The native verification suite and the transition specimen reject unexpected external fetch destinations instead of forwarding them; the GitHub stand-in and loopback traffic stay.
2. The rate-limit burst proof asserts the expected successful statuses as well as the exact 429 counts.
3. The Change record's stale branch and baseline information is corrected; the browser-incarnation regression evidence is recorded; checks run on the previous candidate are distinguished from those run on the final candidate.
4. The transition specimen is kept as historical evidence, with its old-SDK installation prerequisite documented and its repository-root resolution working from the archived path. No permanent second SDK dependency.

External activation stays blocked pending real GitHub OAuth and infrastructure URL-privacy qualification. Public registration and exposure remain separate owner decisions. The inherited database journal-test failure stays with its owner. No further Authn construction is commissioned.

## Closure

The four corrections are in the Change record under "Closure corrections"; the final-candidate checks are in its focused-checks table.
