# @offscreen/admin-web

Screens of Offscreen Control, the local development administration area at `/control`: the account list, an account page with its summary and Usage figures, and the allowance form.

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** This page maps the source and its known gaps.

## Source map

| Path | What it does |
| --- | --- |
| `src/server/index.ts` | `loadAdminEntry`: the server-side admission check every Control page makes |
| `src/queries.ts` | Read options (on request only), the allowance request, and which failures are definitely "not saved" |
| `src/money.ts` | Exact USD ↔ microdollar text |
| `src/components/usage-view.tsx` | The account, and per mode its account and platform limits and settled cost by source |
| `src/components/allowance-form.tsx` | One account's change in flight and its outcome, the mode choice, the draft reset on a new limit version, frozen-command retry and leave warning |
| `src/screens/` | Account list and account detail screens |

Routes: `apps/web/app/(control)/control/`.

## Known gaps

- The account and mode states, the per-account and per-version draft reset and the frozen retry across a refresh or account change are proven by component tests only; no browser journey drives the mode choice.
- No features screen (ADW-25, ADW-26): Admin has no features read or command yet.
- Query keys repeat the owner tag the scope already fences; the mode radios use raw labels instead of the design system's field.

```bash
pnpm --filter @offscreen/admin-web test
```
