# @offscreen/admin-web

Screens of Offscreen Control, the local development administration area at `/control`: the account list, the Usage account list and the platform's freeze, and an account page with its summary, Usage figures, freeze and allowance form.

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** This page maps the source and its known gaps.

The folders and what each is for are listed in [Folders](REQUIREMENTS.md#folders). Routes: `apps/web/app/(control)/control/`, with a `loading.tsx` while admission is checked.

## Development

```bash
pnpm test:unit --filter=@offscreen/admin-web
pnpm --filter @offscreen/admin-web typecheck
pnpm --filter @offscreen/admin-web lint
```

Each source file has its spec beside it; `test/public/` checks the exports and `test/fixtures/` holds shared data and actions. Tests use MSW for the API and `test/next-navigation.ts` as a stand-in for Next's `useSearchParams`.

## Known gaps

- No features view or commands (ADW-25, ADW-26). Admin has no features read or command (its [Features](../../domain/admin/REQUIREMENTS.md) bullet is not built) and the API's `admin` controller has no route for them; the screen needs a granted-account features read (each feature, held or not, configuration, last change: who, when, why) and a features command with a command identity, reason and the same outcome codes as the allowance change.
- The statements are proven by component tests in happy-dom; the end-to-end cases in `apps/web/e2e/control` set a limit and freeze an account in a browser; no screen reader was used to confirm the announcements (ADW-24, ADW-69).
- First-load loading and read-failure messages mount with their text; only the refresh status and the change outcome use persistent live regions.
- The browser's Back within Control leaves a change in doubt without asking (ADW-23): Next offers no way to hold it. Closing, reloading and every link ask.
