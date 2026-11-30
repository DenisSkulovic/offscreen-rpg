# NEXT-E1-24 | assigned proof

**Standing: source PASS for compile and unit; every native gate NOT RUN.**

- `apps/api` `tsc` build: exit 0. `node --test test/story-update-hub.test.mjs`: 19/19 PASS, including the new test (authorized heartbeat control; denial completes the whole subscriber; allocation released; no further authorization calls or events; second authorized stream keeps heartbeating; hub shutdown and reconnect tests unchanged).
- Regression evidence: with only the `story-update-hub.ts` change stashed, the new test FAILS (`completed` false, expected true); 18/19 pass. Restored: 19/19.
- `tools/api-integration` `tsc --noEmit` and `tsc` build: exit 0.
- Reused the installed sibling worktree; no dependency installation.

NOT RUN / owed natively: web-e1 qualification (D1–D3 new fixture, D3 pointer oracle, E2 401 + closure), G02 and G03 against the joined SHA. The D2 settlement assertions (`settled`, revision 2, `scriptedTimedContinuation` title) and the D3 hidden-choice owner-change observation are unexecuted and first run natively.
