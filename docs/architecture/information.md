# Information

**Type:** information view. **Concern:** where does each kind of data live, and which unit is its authority? Schemas are in each package's source; what each package must guarantee about its data is in its requirement set.

To see the tables and their relations drawn from a running database, follow [see the database](../guides/database.md).

PostgreSQL is the one authoritative store, and each kind of data has one owning package (the state-ownership principle is in the [solution strategy](solution-strategy.md)). Every other store holds either a derived copy or transient data, and losing it loses no truth.

## Authoritative data

|Kind of data|Authority|Tables|Lifecycle|May read|May change|
|---|---|---|---|---|---|
|Accounts and sessions|[authn](../../packages/platform/authn/README.md)|`user`, `account`, `session`, `verification`, `account_closure`|Created at first GitHub sign-in; sessions expire or are revoked at sign-out; expired rows are cleared hourly; a closure row stands while its account is closed, and nothing creates one yet|The API, through authn|authn only|
|Stories and their configuration|[stories](../../packages/domain/stories/README.md)|`story`, `story_member`, `story_configuration`, `story_configuration_reference`, `story_receipt`|A story and its members live until deletion, which is not designed; configuration revisions are immutable and kept|Story members, through stories and story-play|stories only, on a member's command|
|Story documents and the Library|[document-collections](../../packages/platform/document-collections/README.md)|`document_collection`, `collection_document`, `collection_document_version`, `collection_edition`, `collection_adoption`, `collection_grant`, `collection_operation`|Versions and editions are immutable; removing a document closes its current version without erasing its text|Collection roles, or the managing package for a managed collection|document-collections only, on its manager's or a role holder's request|
|Passages, choices and story history|[story-play](../../packages/domain/story-play/README.md)|`story_step`, `story_passage`, `story_choice`, `story_setting`|A published passage, its options and the choice made from it are never changed; all are kept for the story's lifetime|Story members, through the API|story-play only|
|Illustrations|[illustrations](../../packages/domain/illustrations/README.md)|`story_illustration`; `story_illustration_offer`|One record for each picture asked for, and one for each picture the Storyteller offered with a passage; deleted when their story is erased|Story members, through the API|illustrations only|
|The Storyteller's workspace and execution evidence|[story-play](../../packages/domain/story-play/README.md)|`story_attempt`, `story_workspace_revision`, `story_inspection_audit`|Every working change is a new revision; execution evidence is kept for the story's lifetime|Allowlisted developers in the development deployment, for a story opted into inspection at its start, checked and audited on every read|story-play only|
|An agent's turns and tool calls|[agents](../../packages/ai/agents/README.md)|`agent_turn`, `agent_tool_call`|A call's record is kept as long as its consumer keeps the scope; erasing the scope makes the result texts unreadable and keeps the row|The consumer of the turn, read-only; for a story as the row above says|agents only|
| Writing skills and their versions | [agents](../../packages/ai/agents/README.md) | `skill_version`, `skill_blob` | Versions and files are immutable; nothing erases one yet | Whoever keeps the versions it was given; for a profile as the row below says | agents only |
|Calls to models|[model-execution](../../packages/ai/model-execution/README.md)|`model_call`|Kept as evidence of what was asked, with which wording, tools, model and settings, and of what was answered and charged; erasing a scope makes the texts unreadable and keeps the row|The consumer that made the call, by joining read-only through its operation|model-execution only|
|Image jobs|[image-jobs](../../packages/ai/image-jobs/README.md)|`model_image_job`, `model_image_job_disposal`; the images in object storage|Rows are kept and hold no account or text; a stored image is deleted when its consumer queues its disposal|The consumer that asked for the image, by joining read-only|image-jobs only|
|Stored text: document bodies and story content|[text-versioning](../../packages/foundation/text-versioning/README.md)|`text_scope`, `stored_text`|Kept for the owning collection's or story's lifetime; erasure removes a text's content and keeps its identity, and is never undone|The owning unit only, through its own reads|document-collections and story-play, each in its own collections or stories; agents, for the results of a story's tool calls|
| Storyteller profiles and which skills they carry | [storyteller](../../packages/domain/storyteller/README.md) | `storyteller_profile`, `storyteller_profile_revision`, `storyteller_profile_member`, `storyteller_profile_revision_skill`, `storyteller_profile_receipt`, `storyteller_builtin_release` | Revisions are immutable; a story pins the revision it uses. The erasure of a deleted account removes what no story uses and nobody else may read; Account Erasure asks for it, and nothing starts that yet | Profile members, the public for public profiles, stories that pinned a revision | storyteller only; built-ins through the publishing tool |
|Provider expense|[usage](../../packages/commerce/usage/README.md)|`usage_account`, `usage_freeze_change`, `usage_limit`, `usage_limit_change`, `usage_limit_window`, `usage_meter`, `usage_meter_day`, `usage_operation`, `usage_allocation`, `usage_operation_window`, `usage_attempt`, `usage_settlement`; earlier records in schema `usage_archive`|Financial facts are kept with no automatic expiry yet ([privacy and data](../product/policies/privacy-and-data.md#when-an-account-is-deleted)); freeze changes, limit changes and settlement records are append-only|Operators with a grant, and the composing package for its own operation|usage only|
|Membership billing|[billing](../../packages/commerce/billing/README.md)|`billing_customer`, `billing_operation`, `billing_membership_ending`, `billing_event`, `billing_subscription`, `billing_invoice`|Subscription and invoice rows are a projection of Stripe's and are rebuilt from Stripe|The API, through billing|billing only|
|Operator access audit|[admin](../../packages/domain/admin/README.md)|`admin.access_audit`|One row per disclosure and per change attempt, written before the effect|Operators with a grant|admin only|

## Derived and transient data

|Data|Derived from|Store|Lifecycle|Authority stays with|
|---|---|---|---|---|
|Search text and chunks|Committed document versions|PostgreSQL (`collection_search_text`, `collection_search_chunk`, `collection_indexed_edition`)|Rebuilt from content; never authority|the collection's stored texts|
|Workflow history|Story Play workflow execution|Temporal, with every payload encrypted by the shared codec|Kept for the namespace's retention period|story-play tables|
|Large workflow payloads|Encrypted payloads over 32 KiB, replaced in history by a reference|Object storage|Write-once, addressed by content hash|story-play tables|
|Progress hints|A publication or status change|Redis publish and subscribe|Not stored; a missed hint is recovered by the next read|story-play tables|
|Development writing previews|The Storyteller's in-progress text|Redis publish and subscribe, on a separate Redis user|Not stored; development inspection only|story-play tables|
|Rate-limit counts|Requests per client in the current window, shared by all API processes|Redis|Expire with their window; without Redis each process counts alone|API|
|Telemetry and agent traces|Application logs, spans and metrics|OpenTelemetry backends and Phoenix, when configured|Backend retention; the cases, texts and marks of a recorded evaluation run until the developer deletes them|Not product data|

## Data that leaves Storyhand

Model requests carry the Storyteller's instructions and the story material a step needs to OpenRouter ([context](context.md)). Nothing else about a story leaves the system, apart from telemetry when it is configured.
