# NEXT-E1-11 | source and delta

Inspected source baseline `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; selected realization details in [group interfaces](../../../../../designs/archive/nextjs-foundation/implementation-record/INTERFACES.md) and [actual routes/consumers](../../../../../designs/archive/nextjs-foundation/implementation-record/SOURCE-MAP.md). No new files below are claimed present.

`use-resolution-command`, `use-control-command`, `resolution-recovery`, `use-fork-historical-scene`, `use-preset-save`, `api/use-campaign-command`, resolution-intent-store. [F](../../../../../designs/archive/nextjs-foundation/implementation-record/INTERFACES.md#f-caller-migration-rules). Actual dynamic campaign route literals frozen in source map.

Exclusive producers: `resolution-recovery.tsx::act` and `api/use-campaign-command.ts` return F1 SnapshotCompletion. `use-resolution-command` and `use-control-command` write directly with capture+issued epoch (remove default allocation). 10 owns view/campaign-settings/campaign-play source, 11 owns their tests. Domain-409 recovery GET gets distinct epoch with initiating capture.
