# NEXT-E1-08 | source and delta

Inspected source baseline `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; selected realization details in [group interfaces](../../../../../designs/archive/nextjs-foundation/implementation-record/INTERFACES.md) and [actual routes/consumers](../../../../../designs/archive/nextjs-foundation/implementation-record/SOURCE-MAP.md). No new files below are claimed present.

Existing authenticated-query-provider/admin-query-provider outer state and inner key; snapshot-write global epochs; QueryClient factory/defaults. New owner and transport under shared/api, page gate under session. [E](../../../../../designs/archive/nextjs-foundation/implementation-record/INTERFACES.md#e-browser-owner-and-protected-transport).

`SessionRefresh` actual mounts in stories index/new use native authClient.useSession; 13 replaces them with provider registration. E1 coordinator owns lifecycle flight, renewal scheduling/observation and simultaneous fences; F1 exact snapshot interface exported here for 10/11.
