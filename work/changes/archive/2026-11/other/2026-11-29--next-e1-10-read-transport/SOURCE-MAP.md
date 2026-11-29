# NEXT-E1-10 | source and delta

Inspected source baseline `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; selected realization details in [group interfaces](../../../../open/nextjs-foundation/INTERFACES.md) and [actual routes/consumers](../../../../open/nextjs-foundation/SOURCE-MAP.md). No new files below are claimed present.

[Read leaves, consumers and SSE rows](../../../../open/nextjs-foundation/SOURCE-MAP.md#web-page-and-call-site-migration); [F](../../../../open/nextjs-foundation/INTERFACES.md#f-caller-migration-rules). Read helpers accept explicit capture, not mutable global lookup.

Exclusive 10 T02 callback consumers: `view.tsx::playFrameDetails`/stage extras/`PlayScene.acceptSnapshot`, `campaign-settings.tsx::CampaignSettingsEditor`, `ui/campaign-play.tsx::CampaignPlay` receive F1 SnapshotCompletion unchanged. Existing view allocates epoch at callback completion; remove it. 11 owns producers and component tests, 10 owns query/transport tests.
