# @offscreen/admin-web

Screens of Offscreen Control, the local development administration area at `/control`: the account list, an account page with its summary and Usage figures, and the allowance form.

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** This page maps the source and its known gaps.

## Source map

| Path | What it does |
| --- | --- |
| `src/server/index.ts` | `loadAdminEntry`: the server-side admission check every Control page makes |
| `src/queries.ts` | Read options (on request only), the allowance request, and which failures are definitely "not saved" |
| `src/money.ts` | Exact USD ↔ microdollar text |
| `src/components/usage-view.tsx` | Account, rules, expenditure and lane state |
| `src/components/allowance-form.tsx` | One account's change in flight and its outcome, the per-lane draft, frozen-command retry and leave warning |
| `src/screens/` | Account list and account detail screens |

Routes: `apps/web/app/(control)/control/`.

## Known gaps

- The lane states, the per-account and per-lane draft reset and the frozen retry across a lane or account change are proven by component tests. The local Admin journey drives the browser on the scripted lane only; the independent live lane is exercised through the API.

```bash
pnpm --filter @offscreen/admin-web test
```
