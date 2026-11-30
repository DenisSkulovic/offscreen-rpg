# NEXT-E1-26 | assigned proof

**Standing: source PASS for the two assigned checks; every native gate beyond the owner's receipt NOT RUN.**

## Run here (installed sibling worktree, no installation)

- `tools/api-integration` `npx tsc --noEmit`: exit 0.
- `APP_RELEASE_SKIP_DOCKER=1 node --test infra/environments/release/web-e1-artifact-qualification.test.mjs`: 22 tests, 22 pass, 0 fail/cancelled/skipped. Includes real local fixture HTTP tests and a stateful docker simulator in which fixtures keep real per-class counters incremented by the simulated private SSR. Discriminating negatives, each failing the receipt: zero/lying upstream counts for successful private SSR, failed exec, incomplete or malformed probe output, never-ready fixture, absent-upstream health failure, secret/credential/identifier/private canary in a static asset or diagnostics, foreign-labelled or failed `rm -f` on the mid-run stop path (container stays in custody), failed network removal, followed redirect (second owned host must stay at zero requests), image identity drift and container image mismatch. Startup races are polled, not refused.
- The generated in-container probe script was syntax-checked with `node --check` and run once against a throwaway local HTTP server; the fixture's own HTTP contract is exercised over loopback.

## Native evidence (owner-operated, against `50bcc446b`)

19/19 passed, 0 failed/cancelled/skipped, 112065.888977 ms, exit 0; owned PostgreSQL fixture removed; Q1 historical API passed. Preserved verbatim; this Change did not re-run it.

## NOT RUN and owed natively

- Rerun of `web-e1` against the joined SHA: the node set changed (C2 rewritten, C2b, C3 strengthened, F1–F3 new); the Next lab host, Better Auth, Playwright and selectors in F1–F3 are unexercised. Selector/status assumptions to confirm on first native run: sign-out status 200/204 with an individual clearing `Set-Cookie`, tab 2 landing on `/sign-in` through the cross-tab hint, `/control` overview heading for the staff context and enter/sign-in landing for the wrong base, `EventSource` request ordering after the held observation, B payload present in the actual RSC response.
- Native packaged-artifact run (`web-e1-artifact-qualification.mjs --confirm-disposable next-e1-artifact`): requires Docker build and owner permission. Real Next behavior for control upstreams (status code and error-boundary shape of a refused private page) is assumed from the streaming `loading.tsx`/`error.tsx` boundary: the harness keys refusal on absent private canary, bounded time and upstream counts, not on a status code.
- G01 joined-source suite, G05, G06, G07.
