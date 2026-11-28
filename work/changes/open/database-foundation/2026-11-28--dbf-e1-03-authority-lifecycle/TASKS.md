# DBF-E1-03 | tasks

Serial T01 → T02 → T03. Source preflight, separate worktree. No live SQL, providers or runtime deployment.

## T01 | Drain actual server work
DEPTH=PATCH. May write `apps/game-authority/src/server.ts`, `apps/game-authority/test/story-seam.test.ts`. Read startGameAuthorityServer, withTimeout, handle and its four named private route handlers, branch-evidence BranchEvidenceDeps, [Server work ownership](EXECUTION.md#server-work-ownership). Implement per-server tracking and close order, thread wrapper through each existing timeout call. Add loopback deferred seam tests per PROOF. No other route or domain changes. T03 owns executable gate. Stop if a timeout caller cannot be threaded without changing its public contract. Receipt exact call-site coverage and close predicates.

## T02 | Guard bootstrap and memoize cleanup
DEPTH=PATCH. Requires T01. May write `apps/game-authority/src/bootstrap/main.ts`, new `apps/game-authority/src/bootstrap/lifecycle.ts`, new `apps/game-authority/test/bootstrap-lifecycle.test.ts`. Read main (after config validation), server.close contract, [Bootstrap custody](EXECUTION.md#bootstrap-custody). Implement helper and wiring, failure precedence, both signal handlers share promise and handled rejection. Add fake tests per PROOF. T03 owns executable gate. Stop on ownership contradiction. Receipt test names and cleanup order.

## T03 | Verify focused boundary
DEPTH=VERIFY. Requires T01/T02. Run PROOF gate. Local fixes only inside assigned paths. Stop on material unrelated failure or needed protocol changes, report actual results. Parent archives and joins after source gate.
