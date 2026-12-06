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

The script exits 2 for a missing browser or a non-loopback URL, 1 when any check fails, 0 otherwise. Story ids and the fixture path are constants at the top of the script.

## Serve (owned loopback ports only)

- Workshop: serve `storybook-static` on a free loopback port you own, for example `python3 -m http.server <wport> --bind 127.0.0.1 --directory storybook-static &`. Record the PID.
- Host: from a scratch copy of the exact candidate, add the temporary `apps/web/app/__ui-d01-e2-fixture/` route (never committed), then start the real Next config on `127.0.0.1:<hport>`. Fixture path checked: `/__ui-d01-e2-fixture/`.
- Do not reuse a port you did not start; refuse occupied ports.

## Results

`<out>/ui-d01-e2-qualify.json` lists every check with `status` (`pass`, `fail`, `manual`), `ms`, DOM node count and scroll/client sizes. Axe `violations` fail a check; `incomplete` is recorded separately as `manualReview` and must be assessed by a person. A `manual` status is not a pass. The rapid and settled Select to Combobox states are both recorded. Do not commit traces or the JSON.

## Cleanup

The script closes its context and browser in `finally`. Afterwards stop only the PIDs you started (`kill <pid>`), confirm the ports are free (`ss -ltn`), and delete the scratch copy and temporary route. All waits are bounded to 10 seconds per step.

## Manual proof checklist

- Triage every axe `incomplete` item.
- IME composition in text input and combobox.
- Visual check of forced colors, reduced motion and dark scheme.
- Scroll feel with 1,000 refs, 5,000-node disclosure and 100-row table.
- Zoom to 200 percent and 400 percent: content reflows, nothing clipped.
- Screen reader names for dialog, popover, menu and form errors.
