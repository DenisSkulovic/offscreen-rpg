# Native browser qualification

`qualify.mjs` drives an already installed Linux Chromium through the pinned `playwright-core` and injects the pinned `axe-core`. It never downloads a browser, never disables the sandbox and aborts any non-loopback request. It is run by the acceptance lead, not by CI.

## Run

```sh
export BROWSER_EXECUTABLE=/path/to/chromium   # or pass --browser
pnpm --filter @offscreen/design-system storybook:build
cd packages/web/design-system
node test/browser/qualify.mjs \
  --workshop-url http://127.0.0.1:<wport> \
  --host-url http://127.0.0.1:<hport> \
  --out "$SCRATCH"          # caller-owned scratch outside the repo
```

The script exits 2 for a missing browser or a non-loopback URL, 1 when any check fails (including a harness error), 0 otherwise. Story ids and the fixture path are constants at the top of the script. At start it fetches `<workshop>/index.json`, asserts every requested story id exists with type `story`, and asserts the 31 non-Composition families equal the table in the script, story for story.

## Serve (owned loopback ports only)

- Workshop: serve `storybook-static` on a free loopback port you own, for example `python3 -m http.server <wport> --bind 127.0.0.1 --directory storybook-static &`. Record the PID.
- Host: from a scratch copy of the exact candidate, add the temporary `apps/web/app/ui-d01-e2-fixture/` route (never committed; no underscore prefix, because Next treats `_` folders as private), then start the real Next config on `127.0.0.1:<hport>`. Fixture path checked: `/ui-d01-e2-fixture/`.
- The route is a Server Component `page.tsx` that exports metadata `title: 'UI-D01 E2 fixture'`, renders a public `Card` with a `Table` whose caption is `Server rendered host table` and whose one static cell is `ssr-row-1`, and renders the shared client fixtures `NeutralComposition` and `ExpressionIsolationFixture` copied from `stories/fixtures/`. Do not copy the story-only sentinel decorator. Readiness is the two fixture test ids, the SSR table text in the raw HTML response, and React hydration of the fixture root.
- Do not reuse a port you did not start; refuse occupied ports.

## What runs

- Workshop families: all 31 families, every story loaded with visible content, plus one scenario per family (native keyboard, action and state, and a negative where applicable).
- Neutral composition (host and workshop): validation, once-only submit with pending refusal, reset retry, rapid and settled Select to Combobox identity, clear, nested dialog Escape and focus return.
- Layout matrix (host and workshop, both fixtures, light and dark): 320, 375, 768 and 1440 CSS px viewport emulation with reflow, text, control-boundary and focus-indicator contrast, forced-colors focus (composite inputs are measured on their InputGroup or ComboboxChips wrapper; every target is measured even after one fails), portal theme parity, axe.
- Component focus (workshop, light and dark, normal and forced colors): InputGroup, ComboboxChips, Checkbox, RadioGroup, Switch and Textarea stories.
- Expression isolation (H01 synthetic only), two independent checks per host and scheme:
  - `expression disabled activation refusal`: arrow keys focus enabled options and the disabled `c-leave`; Enter, Space and a real mouse click at its centre leave selection, label and all counters unchanged, both from `none` and from `c-wait`; each path also selects an enabled option.
  - `expression appearance isolation`: Cold, No art, Conflict and Warm on one mounted fixture; literal semantic fields, options, platform, trigger focus and painted portal values unchanged; counters checked after every style change, before and after the one explicit synthetic command; axe.
- Capacity: 296 visible navigation entries, section 5 expansion and collapse, late-section scroll into the viewport, 100 of 1,000 data rows with paging, exact 40,000 inert characters, late reference search. Timings and DOM counts are recorded, not judged against an SLO. A request during paging fails unless it is a workshop static asset the settled initial load already requested.
- Reduced motion: the `core-select--animated` popup itself, Spinner and Skeleton computed animation under `reduce` versus `no-preference`.
- Tooltip: real Tab and hover. Base UI renders no tooltip role, so the popup is located by `data-slot`.

## Results

`<out>/ui-d01-e2-qualify.json` lists every check with `status` (`pass`, `fail`, `manual`), `ms`, measurements, and on failure the exact `error`. Every check must return an explicit status; a missing status or an unhandled exception is `fail`, and any page error fails the check that raised it. Any console error also fails the check that raised it, with its source URL; no diagnostic is excepted. Axe `violations` fail a check; `incomplete` rules are kept with full node targets and descriptions under `axe.incomplete` and make the check `manual`, which is never a pass. The rapid and settled Select to Combobox cases are recorded separately. Do not commit traces or the JSON.

## Cleanup

Every context is closed in `finally` and the browser closes last. Afterwards stop only the PIDs you started (`kill <pid>`), confirm the ports are free (`ss -ltn`), and delete the scratch copy and temporary route. All waits are bounded to 10 seconds per step.

## Manual proof checklist (unresolved until a person executes it)

- [ ] Triage every axe `incomplete` item in the JSON.
- [ ] IME composition in text input and combobox.
- [ ] Visual check of forced colors, reduced motion and dark scheme.
- [ ] FieldLabel card focus and an InputGroup inside ComboboxContent, in scratch compositions (outline sufficiency and clipping).
- [ ] Scroll feel with 1,000 refs, 5,000-node disclosure and 100-row table.
- [ ] Real browser zoom to 200 percent and 400 percent: content reflows, nothing clipped. The 320 to 1440 px matrix is viewport emulation, not zoom.
- [ ] Screen reader names and announcements for dialog, popover, menu and form errors. Role and name assertions are not assistive-technology output.
