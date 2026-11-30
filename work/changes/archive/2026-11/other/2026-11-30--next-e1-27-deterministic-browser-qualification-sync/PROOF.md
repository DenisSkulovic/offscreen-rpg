# NEXT-E1-27 | assigned proof

**Standing: source PASS for the one assigned check; native NOT RUN.**

## Run here (installed sibling worktree, no installation)

- `tools/api-integration` `pnpm exec tsc --noEmit`: exit 0.

## NOT RUN and owed natively

- Rerun of `web-e1` at the joined SHA by the owner. Unexercised assumptions: Playwright `route.fetch({ maxRedirects: 0 })` followed by `fulfill({ response })` after reading the body; `response.finished()` null for a fulfilled response; the story page opens an `EventSource` that is closed on wake suspension (as F3 observed), so D3's suspension predicate holds; D3's held 202 is delivered to the page (`requestfinished`) and not cancelled by the suspended activation; the owner-change observation resolves into a main-frame document replacement.
- C3 is discriminating: if the renewal truly replaces the document, the failure message lists its document requests and frame URLs and must be reported as a production finding, not weakened.
- G01 and G04–G07 unchanged and NOT RUN.
