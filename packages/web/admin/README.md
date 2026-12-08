# @offscreen/admin-web

Screens of Offscreen Control, the local development administration area at `/control`. The
account list shows only explicitly granted accounts. An account page shows its summary, its
Usage figures and, with an allowance grant, a form that sets the sponsored lifetime cap.

Browser code imports only `@offscreen/admin/schemas`. `./server` holds the admission check
(`GET /api/admin/me`) that every Control page makes. The routes in `apps/web` supply the
session (`OwnerScope`, `PageIdentity`); this package imports no other feature package.

## When a saved change cannot be confirmed

A failed write is not proof that nothing was saved: the response can be lost, or the server
can commit and then withhold the receipt because its final session or grant check failed.

- Only `400 invalid_request` and the `409` codes `allowance_revision_mismatch`,
  `allowance_command_conflict` and `allowance_unavailable` are shown as "not saved".
- Every other failure is shown as "not confirmed". The form is locked and offers a retry
  with the same command ID and the same body. Nothing is retried automatically.
- If the session ended or changed, `OwnerScope` removes the page. No receipt or figure is
  shown and the retry is lost.
- After a reload the screen reads the current policy again. It does not say whether the
  earlier command caused what it shows. Any further change is a new command against the
  revision just read.

## What the figures allow

- While a Usage read is running or has failed, no new change can start. Figures that survived a
  failed refresh are labelled with the time they were read. An unconfirmed change can still be
  retried, because that command is already fixed.
- The form appears when the operator may set some account's allowance. Whether they may set
  this one is decided by the server.
