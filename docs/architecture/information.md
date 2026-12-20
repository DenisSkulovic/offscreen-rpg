# Information

**Type:** information view. **Concern:** where does each kind of data live, and which unit is its authority? Schemas are in each package's source; what each package must guarantee about its data is in its requirement set.

PostgreSQL is the one authoritative store, and each kind of data has one owning package (the state-ownership principle is in the [solution strategy](solution-strategy.md)). Every other store holds either a derived copy or transient data, and losing it loses no truth.

## Authoritative data

| Kind of data | Authority | Tables | Lifecycle | May read | May change |
| --- | --- | --- | --- | --- | --- |
| Accounts and sessions | [authn](../../packages/platform/authn/README.md) | `user`, `account`, `session`, `verification`, `rate_limit` | Created at first GitHub sign-in; sessions expire or are revoked at sign-out | The API, through authn | authn only |
| Stories and their configuration | [stories](../../packages/domain/stories/README.md) | `story`, `story_member`, `story_configuration`, `story_configuration_reference`, `story_receipt` | A story and its members live until deletion, which is not designed; configuration revisions are immutable and kept | Story members, through stories and story-play | stories only, on a member's command |
| Story documents and the Library | [document-collections](../../packages/platform/document-collections/README.md) | `document_collection`, `collection_document`, `collection_document_version`, `collection_edition`, `collection_grant`, `collection_operation` | Versions and editions are immutable; removing a document closes its current version without erasing its text | Collection roles, or the managing package for a managed collection | document-collections only, on its manager's or a role holder's request |
| Passages, choices and story history | [story-play](../../packages/domain/story-play/README.md) | `story_publication`, `story_publication_document`, `story_publication_at_hand`, `story_play_command`, `story_play_admission` | Published passages, receipts and captured configuration are immutable and kept for the story's lifetime | Story members, through the API | story-play only, by publication |
| The Storyteller's workspace and execution evidence | [story-play](../../packages/domain/story-play/README.md) | `working_set`, `working_file`, `working_receipt`, `story_play_working_revision`, `story_retained_draft`, `story_play_attempt`, `story_play_step`, `story_play_tool_effect` | Every working change is an immutable revision; execution evidence is kept for the story's lifetime | Authorized development users, for a story designated inspectable at launch, re-checked on every read (`story_diagnostic_access`, `story_diagnostic_designation`) | story-play only, during a writing attempt |
| Stored text: document bodies and story content | [text-versioning](../../packages/foundation/text-versioning/README.md) | `text_scope`, `stored_text` | Kept for the owning collection's or story's lifetime; erasure removes a text's content and keeps its identity, and is never undone | The owning unit only, through its own reads | document-collections and story-play, each in its own collections or stories |
| Storyteller profiles and writing skills | [storyteller](../../packages/domain/storyteller/README.md) | `storyteller_profile`, `storyteller_profile_revision`, `storyteller_profile_member`, `storyteller_profile_revision_skill`, `storyteller_profile_receipt`, `skill_version`, `skill_blob`, `storyteller_builtin_release` | Revisions and skill versions are immutable; a story pins the revision it uses | Profile members, the public for public profiles, stories that pinned a revision | storyteller only; built-ins through the publishing tool |
| Provider expense | [usage](../../packages/commerce/usage/README.md) | `usage_account`, `usage_limit`, `usage_limit_change`, `usage_limit_window`, `usage_meter`, `usage_meter_day`, `usage_operation`, `usage_allocation`, `usage_operation_window`, `usage_attempt`, `usage_settlement`, `usage_flag`; earlier records in schema `usage_archive` | Financial facts are kept with no automatic expiry; limit changes and settlement records are append-only | Operators with a grant, and the composing package for its own operation | usage only |
| Account features | [entitlements](../../packages/commerce/entitlements/README.md) | `entitlement_feature`, `entitlement_change` | Changes are append-only; retention after account deletion is not specified | Operators with a grant, and Story Play for the account it admits | entitlements only |
| Operator access audit | [admin](../../packages/domain/admin/README.md) | `admin.access_audit` | One row per disclosure and per change attempt, written before the effect | Operators with a grant | admin only |

## Derived and transient data

| Data | Derived from | Store | Lifecycle | Authority stays with |
| --- | --- | --- | --- | --- |
| Search text and chunks | Committed document versions | PostgreSQL (`collection_search_text`, `collection_search_chunk`, `collection_indexed_edition`) | Rebuilt from content; never authority | the collection's stored texts |
| Workflow history | Story Play workflow execution | Temporal, with every payload encrypted by the shared codec | Kept for the namespace's retention period | story-play tables |
| Large workflow payloads | Encrypted payloads over 128 KiB, replaced in history by a reference | Object storage | Write-once, addressed by content hash | story-play tables |
| Progress hints | A publication or status change | Redis publish and subscribe | Not stored; a missed hint is recovered by the next read | story-play tables |
| Development writing previews | The Storyteller's in-progress text | Redis publish and subscribe, on a separate Redis user | Not stored; development inspection only | story-play tables |
| Rate-limit counts | Requests per client in the current window, shared by all API processes | Redis | Expire with their window; without Redis each process counts alone | API |
| Telemetry and agent traces | Application logs, spans and metrics | OpenTelemetry backends and Phoenix, when configured | Backend retention | Not product data |

## Data that leaves Storyhand

Model requests carry the Storyteller's instructions and the story material a step needs to OpenRouter ([context](context.md)). Nothing else about a story leaves the system, apart from telemetry when it is configured.
