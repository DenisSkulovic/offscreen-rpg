# UI-D01-06 | First checkpoint and focused AuthN replay

2026-12-07 (Europe/Vilnius). Tested candidate [`1acdff9fe098d17a3d4da4c24baa1c891061ed7c`](https://github.com/DenisSkulovic/offscreen-rpg/commit/1acdff9fe098d17a3d4da4c24baa1c891061ed7c), tree `5c5c1cbe73a36b21fcc9db338b364637b3b76226`. Acceptance-lead inspection of owner-executed native receipts. Main observed `8c8a79de157816c132053db1fb908073cb5a76cf`; source checkpoint not joined. Raw archives retained by owner in Downloads, not committed. These are bounded first-checkpoint results, not full P1–P4 or final acceptance. Node 24.19.0, pnpm 11.19.0, existing Chromium 153, isolated loopback namespace, actual Next 16.3.5. No real OAuth, provider, live service or deployment.

## Raw evidence

- `ui-d01-e2-checkpoint-receipt-hq1anv_l.zip` SHA256 `2cc1898883ae71003c722351ec3a56323c5453ab3a4d6593be394edfd0d447d9`; `results.json`, `e1-browser.json`, `storybook-index.json` and command logs; elapsed 210.936s. Prior runner attempts blocked by isolation/cache/executable resolution before meaningful app proof; do not infer product failures from them. F uses verified native policy cache, exact content store and frozen strict-peer install. No bypass or registry downloads.
- `ui-d01-e2-auth-replay-bebuc0g9.zip` SHA256 `aa624b4ce83724d113f46c971809e47f1477adecca16683cd88c6392e6e1846a`; `replay-result.json`, `auth-replay.json`, `outer-result.json`, `next-dev.log`; elapsed 8.937s; reused retained exact scratch tree, generated Next dev outputs may change, tracked source preserved. No reinstall, rebuild or lint replay. Mock holds each response until duplicate/pending assertions finish. Private React host-property probe used only as diagnostic to observe attachment, not a production dependency.

| Witness | Actual disposition |
| --- | --- |
| Frozen strict-peer offline install, native policy and lockfile preservation | PASS (2.405s, policy cache reused); exact candidate |
| DS format | PASS; earlier format-only correction already published |
| Web native Turbo production build and standalone public startup | PASS (10.334s build) |
| Actual emitted semantic CSS, E1 used min-h-11 and bg-primary | PASS; provisional sentinel absence only, not complete trace/prune proof |
| Production public home/sign-in/callback error/not-found, keyboard/forced color/reduced-motion | PASS for tested light/dark, applicable viewport and contrast assertions |
| Development account, long identity wrapping, error boundary, 401 redirect and keyboard | PASS for tested cases using synthetic trusted HTTPS loopback API |
| F original E1 browser | 11/13 PASS; sign-in and sign-out pending checks timed out, zero matching POST; preserve original failures |
| Focused AuthN replay | 4/4 PASS, 10/10 attempts exactly one expected POST: light/dark sign-in failure, non-stealing focus and success; light/dark sign-out failure and success; pending disabled, retry, focus restoration, mock destination. No unexpected page errors/external requests. Both initial sign-out controls were not attached on first diagnostic; attachment observed before press. Supports timing explanation, not definitive original root cause or proof of pre-hydration behavior. Expected synthetic HTTP 400 console errors only. No AuthN changes warranted. |
| Storybook static build | PASS (6.178s), 63 generated stories |
| Story ID preflight | FAIL: expected `core-dropdown-menu--actions`, actual `core-dropdownmenu--actions`; other seven match |
| Web lint negatives | 170/170 PASS (151.133s); direct configured checks only; not universal relative/dynamic/transitive enforcement |
| Maintained `qualify.mjs` | NOT RUN; missing proof assertions and ID defect, see TASKS |
| P1–P4 final, pruned/trace closure, actual shared fixtures, HMR, manual accessibility/AT, full capacity and H01 | OPEN/NOT RUN for outstanding portions; no false pass. P5 separate, G06 held |

Initial production CSS one file 87,208 raw / 13,726 gzip bytes, JS 14 files 1,123,117 raw / 346,168 gzip; snapshot assets only, not incremental cost or product performance claim. Full native selected A closure and M03 comparison remain acceptance-lead work. Bounded first Web/theme preservation witness sufficient on tested SHA after AuthN replay; rebind affected evidence on repair/reconciliation. No main checkpoint until actual coherent diff, essential checks and current-main reconciliation satisfy policy. Retain F scratch `/tmp/ui-d01-e2-checkpoint-hq1anv_l` and both archives for evidence, no destructive cleanup. Candidate group/packet state corrected by this documentation handoff; no executable source changes or new execution authority.

## Assigned repair scope

See [TASKS](TASKS.md) for precise T01–T06 under existing commission. Actual source inspection confirmed native className forwarding gaps, pagination role mismatch, missing client boundary on BreadcrumbLink, unguarded motion and spinner semantics; browser behavior of those new primitives not yet run. Maintained harness has missing assertions, axe status overwrite and wrong fixture route; expression fixture does not test independent platform meaning; capacity data only creates first page. Correct proof rather than treat static build/test totals as behavioral qualification. No speculative AuthN changes. Acceptance lead retains all actual native heavy runs and reviews repaired evidence; no new architecture review unless consequential contradiction arises.

## Repair source receipt

Source repairs T01–T06 landed on `change/ui-d01-06-e2-qualification` from `1f06c5055`; no AuthN, dependency, lock or Web source change. Focused checks run once from the repo root: DS typecheck PASS (stories and `.storybook` included), DS vitest 43/43 PASS, `prettier --check packages/web/design-system` PASS, ESLint on DS TS/TSX PASS, `node --check test/browser/qualify.mjs` PASS. NOT RUN: Web build, Storybook build, any browser execution of the rewritten `qualify.mjs` (about 2,400 lines, never exercised), lint negatives, pruned install, P1–P4.

| Task | Result |
| --- | --- |
| T01 | `ComboboxInput` forwards native `className`/`disabled` to the input and styles its group via `groupClassName`; blank trigger/clear/remove labels refused; `InputGroupButton` keeps the state-callback merge; `BreadcrumbLink` module is `'use client'`; `PaginationLink` is a real `<a>` using `buttonVariants`, no button role |
| T02 | 68 component-owned `animate-*`/`transition*` utilities gated with `motion-safe:` in 21 components (checkbox `transition-none` left as is); `Spinner` decorative unless named, named spinner is `role=status`; stories show both |
| T03 | Neutral composition: controlled reference identity and status, linked help/error, ref-owned in-flight guard, visible submit count, 1,000 logical rows paged 100 with native previous/next; shared `fixtures/expression-isolation.tsx` with fixed authority, disabled `c-leave`, local appearance and zero-side-effect counters; `test/fixtures.test.tsx` pins this contract (beyond the listed paths) |
| T04/T05 | Rewritten harness: `index.json` story-id preflight, corrected dropdown id, `/ui-d01-e2-fixture/` host route and SSR readiness, strict `check()` accounting, shared neutral and H01 scenarios on host and workshop, capacity, 31-family scenario table, explicit manual items |

Expected first-run findings the acceptance lead should read as product signal, not harness noise: control-border contrast asserted at 3:1 may fail on `border-input`; a spinner still animating under reduced motion fails. The reduced-motion check ignores a bare `duration-*`. The scratch host `page.tsx` must use the title, caption and cell text defined as `HOST_SSR` in the harness (documented in `test/browser/README.md`). No story `play` edits were made. P5 separate, G06 held.

