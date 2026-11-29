# DER-E1-02 | dispatch

T01 → T02 → T03. Predecessor 01 source receipt and shared process helper verified before dispatch.

## T01 | Immutable receipt and node proof
Write `infra/images/distribution/kind-image-loader.mjs`, new `infra/images/distribution/der-agent-artifact.test.mjs`. Anchors: `readAgentBundleEvidence` 702–761, `ensureAgentArtifact` 768–799, `ensureKindImage` 536–659, `readKindImageIdentity` 366–394; `apps/agent-worker/src/build-bundle.ts` exported helpers read-only. Implement EXECUTION §§1–2; verify injected command invocations and comparisons. Test new file with node --test. Stop if Docker ID contract contradicts actual inspected source. No real docker run.

## T02 | Fresh artifact gate and exact client identity
After T01. Write `D/application/dev-agent-observation.mjs`, `D/application/dev-agent-status.mjs`, `D/application/dev-agent-client.mjs`, `D/application/dev-lifecycle.mjs` agent-readiness call only, `DT/dev-agent-worker.test.mjs`, `DT/dev-web-readiness.test.mjs`; read `D/cli/dev-tilt.mjs` selected status route. Implement EXECUTION §3: classifier is pure consumer of fresh proof; `evaluateAgentReadiness` production obtains it, status input obtains it, exec under lock obtains fresh pre/post proof. Update `collectAgentWorkerStatusInput` in dev-agent-status to produce the fresh proof; `dev-status.mjs::classifyOptionalAgentWorker` already spreads that input into classifier. Keep CLI selected status and ordinary status behavior unchanged. Tests use injected reader; do not default to accepted tag IDs when proof missing. Run host fixture and dev-tilt tests (add exact cases to existing owner). Receipt: same-config/different-target, retargeting, changed container, changed generation refuse.

## T03 | Native artifact receipt and journal contract
After T02. Write `AW/test/qualification-native.mjs` `loadApp`, `loadOwners`, `admittedArtifact`, `observe` image part; `AW/test/qualification.mjs` artifact keys/receipt/image fence; `AW/test/qualification-native.test.mjs`, `AW/test/qualification.test.mjs`. Implement EXECUTION §4. Run exact two fixture suites; do not execute qualification CLI. Receipt: host bundle hash inequality allowed, actual image SHA/pins/plugin snapshot mismatch refused, image ID is Docker target not config ID. No weakening historical oracle.
