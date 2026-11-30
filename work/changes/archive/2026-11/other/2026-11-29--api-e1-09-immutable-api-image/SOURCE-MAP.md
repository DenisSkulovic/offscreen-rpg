# API-E1-09 | inspected source and ownership

Main `579aa750333be3df2b7ca23b5c1328962d74a27a`. Current accepted candidate `52fafa61558bc6b85077da0c174498f07ce59ace`. Paths relative to repository root; new artifacts are explicitly identified in TASKS. DER-dependent anchors refer to current pre-correction source and frozen corrected postconditions, not claims of implemented predecessor code.

infra/images/development/image-plan.mjs::fingerprintDevImageContext, agentArtifactRef, parseAgentArtifactRef; Dockerfile installed/agent-build/agent-runtime/runner; build.sh::computeAgentImageFingerprint, ensureAgentArtifact; load-dev-slot-image.sh --agent-artifact branch; infra/images/distribution/kind-image-loader.mjs::validateRefForProfile, ensureKindImage, ensureAgentArtifact. Actual artifact digest and node config/manifest/target are distinct after DER02. DER04 owns publication and timing; consume its joined paths or serialize reconciled edits, not physical-context optimization.

**Write collision:** DER02 loader; DER04 shell/timing; NEXT chart and image-related files serialize only actual overlapping paths.

**Preservation:** existing legacy API/Next routes, Worker-only profile and default/release graphs, no real provider/game effects. No broad search or redesign delegated; confirm named anchors and predecessor signatures only. Material discrepancy stops affected task.
