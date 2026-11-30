# API-E1-14 | inspected source and ownership

Main `579aa750333be3df2b7ca23b5c1328962d74a27a`. Current accepted candidate `52fafa61558bc6b85077da0c174498f07ce59ace`. Paths relative to repository root; new artifacts are explicitly identified in TASKS. DER-dependent anchors refer to current pre-correction source and frozen corrected postconditions, not claims of implemented predecessor code.

tools/dev-environments/src/application/dev-agent-observation.mjs::prepareAgentHandoff,completeAgentActivation,activateAgentRecord,classifyAgentWorker; dev-agent-park.mjs::parkOptionalAgentWorker,buildAgentParkInputs; dev-agent-status.mjs::collectAgentWorkerStatusInput; dev-lifecycle.mjs::rollbackFailedOwnedStartup,readDevSlotDesiredReplicas,runOwnedEnvironmentParkOperation,runScopedDevTiltLaunch,persistAgentSession,runDevEnvironmentStop; domain/dev-environment-session.mjs::parkSelectedEnvironment,desiredLeftoverRoles; dev-status.mjs::collectSelectedSlotReadiness,applySelectedSlotHostReadiness,printDevStatus; cli/dev-tilt.mjs::buildTiltLaunchInput,runDevSelectedStatusCli. DER01 fixes process authority and serialized publication. Reuse DER02 fresh image identity/DER03 actual observation, no fabricated stopped.

H01 consumer only: 15 `verifyApiJournal` checks exact registry-bound prefix; 13 shared capacity and 10 checkpoint CAS. Handoff/ready refuses invalid continuity; owned park does not treat journal integrity as process ownership. See [JOURNAL-CUSTODY §3](../JOURNAL-CUSTODY.md).

**Write collision:** DER01–03 corrected lifecycle/status; NEXT-E1-17 status/CLI reconciliation; 13 and 16 shared owners sequential.

**Preservation:** existing legacy API/Next routes, Worker-only profile and default/release graphs, no real provider/game effects. No broad search or redesign delegated; confirm named anchors and predecessor signatures only. Material discrepancy stops affected task.

**DER01 corrected ABI:** `observeV2SessionOwnership({owner,session,processDeps,checkout})` returns state/reason/tilt/forward/incarnation/processesStopped. `pendingSpawn` in existing private v2 session is an unknown/refusal, even if base flags say parked/active; only owning spawn transaction may settle/clear it. Preserve full exact incarnation (scope, PID, ticks, startedAt), original child identity, owner/slot lock and latest same-incarnation publication. Do not introduce independent lease, overwrite pending, or signal/scale on unknown. DER02 adds exact admitted Docker and Pod/container/restart/node tuple; use actual joined result, not an inferred ABI. See current DER01/02 packets.
