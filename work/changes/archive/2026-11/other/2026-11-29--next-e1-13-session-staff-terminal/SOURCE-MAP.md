# NEXT-E1-13 | source and delta

Inspected source baseline `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; selected realization details in [group interfaces](../../../../../designs/archive/nextjs-foundation/implementation-record/INTERFACES.md) and [actual routes/consumers](../../../../../designs/archive/nextjs-foundation/implementation-record/SOURCE-MAP.md). No new files below are claimed present.

`SessionRefresh`, `SignOutButton`, `admin-transport.ts` exact functions, admin panels/enter/exit, terminal-connect form. [B/E/F](../../../../../designs/archive/nextjs-foundation/implementation-record/INTERFACES.md#b-lifecycle-adapter); [route map](../../../../../designs/archive/nextjs-foundation/implementation-record/SOURCE-MAP.md#exact-proposed-guarded-alias-map).

`SessionRefresh` currently mounted only by stories/index and stories/new (default redirectOnExpiry), native hook renews browser cookie; E1 provider registration replaces native call without losing renewal. SignOutButton explicit transition remains separate; no new staff-only refresh.
