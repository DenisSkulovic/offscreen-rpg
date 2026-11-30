# API-E1-16 | assigned proof boundary

**Standing:** Source gate PASS. Host fixture `node --test tools/dev-environments/test/dev-api-foundation-client.test.mjs`: 29/29 pass (real bound journal/registry on temp dir, real slot flock, fake spawn). Helper fixture `apps/api/test/foundation-operator-http.test.mjs` (27 cases, disposable loopback server) written and syntax-checked only: NOT RUN, needs compiled dist, executes at API-E1-17 after build. No cluster, native, build or provider action.

Known notes (planner/owner, none blocking): `TOTAL_RESPONSE_CAP` 16384 is unreachable through `runOperatorHelper` (max 2 items x 4096), so only the per-item cap is proved. `runApiHelperFrame` calls terminate() twice on a never-closing child (TERM, KILL, TERM, KILL; local, bounded). A child past the 25s deadline that already emitted a complete valid reply is still classified from that reply.

Joint proof owned by 17 (compiled helper fixture, joint fixture) and 18 (native owner exec). A source gate is not behavior PASS.
