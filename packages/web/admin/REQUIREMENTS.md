# Admin Web requirements

The requirement set of `@offscreen/admin-web`, in the [requirement-set shape](../../../.agents/rules/documentation.md#requirement-sets). The source map and known gaps live in the [package README](README.md).

Accepted scope: ADM-D01 E1/A, accepted for local development on 2026-12-08. Server-side authority, audit and bounds are owned by [`@offscreen/admin`](../../domain/admin/REQUIREMENTS.md); this set covers what the browser must and must not do with them.

## Purpose

Give a designated local operator an honest view of the accounts they were granted and a safe way to set one account's sponsored lifetime allowance. Consumer: the thin `/control` routes in `apps/web`.

## Required behavior

- **Backend-authorized entry.** Every Control page, whether reached by link, direct URL, reload or server rendering, asks the API (`GET /api/admin/me`) before rendering the shell or any private data. A user without `control.enter`, or a host without Admin routes, sees a 404; an unavailable API shows "Control is unavailable", never the shell.
- **Only permitted data.** The list shows only the accounts the API returns, with a "My account" shortcut only when the operator's own account is among them, and filters them locally. The account page shows the summary and Usage figures only as the API returns them. 403 and 404 both read "not available", without saying which.
- **Honest states.** Loading, refused, failed, missing account, ambiguous account, missing policy, missing allowance, missing or ambiguous lane, and unknown funding attribution are each shown as what they are. Without a single lane the page shows the account but no policy, allowance, money figure or change form. No lane state is presented as "ready to spend". Recorded expenditure is labelled as not a supplier invoice. A failed read offers an explicit retry.
- **Name what is administered.** The account page identifies the lane-owned policy it shows and changes, and its transport (scripted or live), beside the allowance, the rules and the expenditure; scripted figures are never presented as real money.
- **Exact money.** Amounts are shown exactly from integer microdollar text, with signed remaining amounts (negative headroom stays negative). Input is a plain non-negative USD amount with at most 6 decimal places, converted to microdollars without floating point; anything else is not submittable.
- **The change form.** It appears when the operator holds an allowance grant for some account; whether this account may be changed is decided by the server. It sets the whole lifetime cap, not an increment. A reason is required. A preview of remaining headroom is computed from the figures on screen and labelled as a preview, not a reservation. A cap below settled plus held amounts needs explicit confirmation that those amounts remain owed.
- **No change from stale figures.** While a Usage read is running or has failed, no new change can start. Figures kept after a failed refresh are labelled with the time they were read.
- **Definite versus unconfirmed.** Only `400 invalid_request` and the 409 codes `allowance_revision_mismatch`, `allowance_command_conflict`, `allowance_unavailable` and `allowance_preparation_required` are shown as "not saved", followed by a fresh read. `allowance_preparation_required` says that protected accounting preparation is required before this account can take an allowance; after it, the operator submits a new change from the fresh read. Nothing polls or waits for preparation (owner decision 2026-12-10; `allowance_preparation_required` is `(not built)`). Every other failure, including 503 `unavailable`, a lost response and an unreadable success, is shown as "not confirmed: may or may not have been saved".
- **Explicit retry.** An unconfirmed change locks the form and offers a retry that sends the identical frozen command: same command ID, same body. A new change always gets a new command ID and the lane and revision just read; the server refuses it rather than apply it to another lane's policy ([stable policy identity](../../domain/admin/REQUIREMENTS.md#required-behavior)). A change belongs to one account: a refresh that shows another account (even on the same lane), or no single account, discards the draft, confirmation, outcome and retry. Within that account, a refresh that shows another lane empties the draft and its confirmation; an unconfirmed change survives it, and any refresh with no lane, and its outcome or refusal names the lane it was sent to.
- **Reload.** After a reload the screen reads the current policy again. It does not say whether an earlier unconfirmed command caused what it shows, and it warns before leaving a page that holds an unconfirmed retry.

## Invariants

- **No optimistic financial success.** A change is shown as saved only from an acknowledged receipt (`applied` or `sameCommand`), and the figures are then read again from the server. No cap, balance or affordability is computed and shown as fact.
- **No automatic mutation.** Nothing retries a change, rebases a stale revision, generates a new ID for a retry, or sends a queued change later by itself.
- **Session fence.** Private Control data is scoped to the signed-in session's owner tag. When the session ends or changes, `OwnerScope` removes the page: no figure or receipt is shown to the new session and the pending retry is lost.
- **No background audited reads.** Every read is audited by the server, so reads happen only when a screen opens or the operator asks: no polling, no automatic retry, no refetch on focus or reconnect, nothing cached after leaving.
- **Browser boundary.** Browser code imports only `@offscreen/admin/schemas`, validates every response against it, and never imports server packages, credentials or grant data. `./server` is server-only. This package imports no other feature package; `apps/web` routes supply the session (`OwnerScope`, `PageIdentity`).

## Not required

- Deciding authorization, auditing, concealment or financial validity: [`@offscreen/admin`](../../domain/admin/REQUIREMENTS.md) and [Usage](../../commerce/usage/REQUIREMENTS.md#required-behavior).
- A receipt lookup, an audit view, grant management, browser persistence of figures, or any production staff surface.
- Latency targets; none is selected (see the [domain package](../../domain/admin/REQUIREMENTS.md#bounds)).
