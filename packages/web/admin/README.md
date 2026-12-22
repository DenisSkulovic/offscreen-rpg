# @offscreen/admin-web

Screens of Offscreen Control, the local development administration area at `/control`: the account list, the Usage account list and the platform's freeze, and an account page with its summary, Usage figures, freeze and allowance form.

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** This page maps the source and its known gaps.

## Source map

| Path | What it does |
| --- | --- |
| `src/server/index.ts` | `loadAdminEntry`: the server-side admission check every Control page makes, one attempt |
| `src/queries.ts` | Read options (on request only: no retry, no refetch, nothing kept), the allowance and freeze requests, and Admin's definite "not saved" refusals |
| `src/money.ts` | Exact USD ↔ microdollar text |
| `src/components/usage-view.tsx` | The account, and per mode its limits (any number, with scope, window, period end and amounts) and its spending by scope a page at a time |
| `src/components/allowance-form.tsx` | One account's change in flight: the mode choice, the frozen command and its retry, the draft reset on a new limit version, and the leave warning |
| `src/components/allowance-draft.tsx` | The draft: amount, reason, headroom preview and the confirmation below what is counted |
| `src/components/change-outcome.tsx` | Saved, not saved or not confirmed for a limit or freeze change, in persistent live regions, with focus moved to the outcome, and the leave warning |
| `src/components/freeze-control.tsx` | Frozen or not with the last change, the Freeze or Unfreeze button and its dialog |
| `src/components/platform-freeze.tsx` | The platform's freeze on the list page |
| `src/components/usage-accounts.tsx` | Usage's account records, one page at a time |
| `src/components/read-states.tsx`, `local-time.tsx` | Loading and failed reads; an instant in the operator's local date and time |
| `src/components/control-shell.tsx` | The Control header, the unavailable screen and the route's loading view |
| `src/screens/` | Account list (filter kept in the address as `?filter=`) and account detail screens |

Routes: `apps/web/app/(control)/control/`, with a `loading.tsx` while admission is checked.

## Development

```bash
pnpm test:unit --filter=@offscreen/admin-web
pnpm --filter @offscreen/admin-web typecheck
pnpm --filter @offscreen/admin-web lint
```

Tests use MSW for the API and `test/next-navigation.ts` as a stand-in for Next's `useSearchParams`.

## Known gaps

- No features view or commands (ADW-25, ADW-26). Admin has no features read or command (its [Features](../../domain/admin/REQUIREMENTS.md) bullet is not built) and the API's `admin` controller has no route for them; the screen needs a granted-account features read (each feature, held or not, limit, today's use, last change: who, when, why) and a features command with a command identity, reason and the same outcome codes as the allowance change.
- Every statement is proven by component tests in happy-dom; the local Admin journey (`pnpm test:admin:e2e`) drives the account page, its limit form and its freeze in a browser; no screen reader was used to confirm the announcements (ADW-24, ADW-27).
- First-load loading and read-failure messages mount with their text; only the refresh status and the change outcome use persistent live regions.
