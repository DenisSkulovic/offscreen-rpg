# ADW-CONF-01 | Admin Web meets its requirement set

**Type:** Improvement (maintenance against the baseline)
**State:** Done, 2026-12-11. Squash-merged to `main`.
**Parent:** [Component requirements](../../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation): align the web packages' code to their sets.

## Requirements

Judged against the [admin-web set](../../../../../packages/web/admin/REQUIREMENTS.md), ADW-1 to ADW-31, whose statements are unchanged. Markers changed: the `(not built…)` markers of ADW-10, ADW-14, ADW-20 and ADW-24 are removed; the reasons of ADW-25 and ADW-26 now name the missing Admin read or command and API route. ADW-20's outcome codes are Admin's ([Outcomes](../../../../../packages/domain/admin/REQUIREMENTS.md)).

## Result

| Statement      | Change                                                                                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ADW-10         | Read times (figures kept after a failed refresh, "Observed at", "Created") are a `<time>` in the operator's local date, time and time zone, not ISO text.                                   |
| ADW-14         | The reason starts empty and is `required`; an empty reason blocks the change without an error, a blank one says "Enter a reason."                                                           |
| ADW-20         | `404 not_available` and `503 unavailable` are definite "not saved" refusals followed by a fresh read; `outcome_unknown` and every other failure stay "not confirmed" with the frozen retry. |
| ADW-24, ADW-27 | The outcome sits in persistent live regions (saved: `status`; not saved and not confirmed: `alert`) and focus moves to it when it arrives.                                                  |
| ADW-9, ADW-27  | Loading is announced (`role="status"` with text), and a refresh announces "Reading the figures again…" in a persistent region. Screen states are guard clauses, not nested ternaries.       |
| ADW-3          | The list filter lives in the address (`?filter=`, written with `replaceState`, no read); the field only edits it.                                                                           |
| ADW-27         | Mode radios and the below-counted confirmation use the design system's `Field`, `FieldTitle` and `FieldLabel`; inputs are labelled by `htmlFor`.                                            |

The 356-line allowance form is three cohesive files: the change in flight and mode choice, the draft (with its decision in two pure helpers) and the outcome. `apps/web` gains `app/(control)/control/loading.tsx` (renders `ControlLoading`) so a page is never blank while admission is checked.

**Removed:** the prefilled reason; the owner-repeated known gap on query keys (the key keeps the owner tag the query lint requires); raw `<label>` wrappers around controls; the admin entries in `eslint-suppressions.json` (pruned, the debt is fixed); `components/read-failure.tsx` (now `read-states.tsx` with the loading view).

**Not built:**

- ADW-25, ADW-26: Admin's Features bullet is not built and the API `admin` controller has no route. The screen needs a granted-account features read (each feature, held or not, limit, today's use, last change: who, when, why) and a features command (command identity, required reason, same grant, audit, replay and outcome codes as the allowance change).

## Verification

admin-web 66 PASS, 2 todo (ADW-25, ADW-26); first run against the old code: ADW-10, ADW-12 (reason), ADW-14, ADW-20 (two cases), ADW-24 (three cases), and the list's ADW-3 address and ADW-9 loading cases failed. Typecheck clean (package and `apps/web` after `next typegen`); eslint clean on the package and the Control routes; `check:structure --prune` PASS. Journey NOT RUN; announcements not checked with a screen reader.

## Review

Independent review before merge: no Critical or High; the allowance command's identity, frozen retry, no automatic resend and the six definite refusals were confirmed against Admin's outcomes, and no test was lost or weakened. Corrected before merge: the filter field follows the address when it changes from elsewhere (it kept stale text after a link to `/control`), and "Try again" joins a read still in flight instead of cancelling it and starting another audited read. Left as known gaps: first-load loading and failure regions mount with their text, so their announcement is unverified; `loading.tsx` does not cover the layout's admission check on a full load; `LocalTime` formats only on the client, so a future server prefetch would need a client-only time.
