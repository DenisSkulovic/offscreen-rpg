# NEXT-E1-07 | source and delta

Inspected source baseline `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; selected realization details in [group interfaces](../../../../../designs/archive/nextjs-foundation/implementation-record/INTERFACES.md) and [actual routes/consumers](../../../../../designs/archive/nextjs-foundation/implementation-record/SOURCE-MAP.md). No new files below are claimed present.

`src/server/{nest-reader,parse-nest-json,viewer,admin-actor,seed-authorized-query}.ts`, `app/sign-in/page.tsx`. [D](../../../../../designs/archive/nextjs-foundation/implementation-record/INTERFACES.md#d-guarded-ssr-transport). Existing `requireViewer`/`requireAdminActor` are request-memoized.
