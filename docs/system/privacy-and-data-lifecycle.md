# Privacy and data lifecycle

**Type:** system requirements. **Owns:** how personal data and story content are kept private across the system: what responses, telemetry and diagnostics may contain, and how erasure reaches every copy. **Does not own:** who may access a resource ([identity and access](identity-and-access.md)), secrets and credentials ([security boundaries](security-boundaries.md)), or the promises made to participants ([privacy and data](../product/policies/privacy-and-data.md)), which constrain this set.

## Purpose

A participant's account details, Story Prompts, guidance, stories and Library are personal data ([what is personal data](../product/policies/privacy-and-data.md#what-is-personal-data)). Every unit that stores, returns, logs or traces them must keep them within the story's participants and the authorized operators, and an authorized erasure must reach every copy. Where data lives is in the [information view](../architecture/information.md); how telemetry stays free of private content is in [telemetry](../architecture/concepts/telemetry.md).

## Required behavior

### What a response carries

- A response is an authorized projection for its reader, defined by a strict public schema, never a stored row. Adding a field is an explicit projection change.
- Reading a story discloses its published passages and Library, never the Storyteller's workspace ([what participants see](../product/storyteller/library-and-workbench.md#what-participants-see)): no drafts, unpublished proposals, research notes, raw prompts, execution internals, tool identifiers, financial receipts, token details or provider diagnostics.
- A progress hint names only the resource and its version. It carries no passage, draft or other private text.
- Private responses are never stored in a public or shared cache. A story's picture is the one that the reader's own browser may keep for that person. It asks before a page shows the picture again, and the right to read is checked then. A copy in a browser cannot be called back, by erasure neither.
- Developer inspection is a separate projection with its own authorization ([identity and access](identity-and-access.md#operator-and-developer-access)); no ordinary route returns its content.

### What a browser keeps

- Text that a person typed and has not yet used may be kept in the storage of the one browser tab it was typed in, for the account that wrote it, and nowhere else in a browser.
- It is removed when it is used, when another account signs in at that tab, when the person signs out, or with the tab. A session that ends leaves it.
- A tab that shows a public page while the person signs out in another one is not told, and keeps the text until a signed-in page of another account opens in it or it closes.
- Only the account that wrote it is shown it. A page whose session ended shows none of it, it is sent only by a command that the person makes, and no log or report holds it.
- A page tells the writer's account by a one-way mark that says nothing about the person and proves nothing to any server ([Authn](../../packages/platform/authn/REQUIREMENTS.md), AN-112 to AN-115).

### Erasure

- Deleting an account follows the product's periods ([when an account is deleted](../product/policies/privacy-and-data.md#when-an-account-is-deleted)): the account is closed at once, an erasure of its private content starts when the 30 days end, and the records that stay are deleted when their own period ends. A restored account is not erased. Database backups may hold a copy until their own [bound](#bounds); restoring one must not bring erased content back. `(not built)`
- The erasure of a deleted account is led by [Account Erasure](../../packages/domain/account-erasure/REQUIREMENTS.md). Each unit erases its own part: the stories first, then the collections and the profiles, and the account's details last, because the closed account is the only record that work remains. Once it has begun, the account cannot be restored. A step that fails is taken up again by a later run. `(not built)`
- An authorized erasure of story content reaches every copy the system holds: the story's passages with the look of their scenes and options, its Library, the Story Prompt and creative guidance in every configuration revision, and its illustrations: what was to be drawn, whether it was offered with a passage or written after a request, and what the latter was written from, their stored images and the images an image provider still holds for them. A reference Library that the story used is its owner's and stays. Illustration images are deleted from object storage and the provider is asked to delete its copies, retried until it confirms. Two copies remain out of reach and are stated as such: a submission whose response was lost before the provider named the job cannot be found at the provider, and a failed illustration's stored image in a story not erased stays until that story is erased; whether the live provider honors that is not yet qualified, so live illustrations stay disabled ([Stories](../../packages/domain/stories/REQUIREMENTS.md#invariants), [Story Play erasure](../../packages/domain/story-play/REQUIREMENTS.md#erasure)).
- What remains after erasure is only what is permitted to remain, such as identities, digests, states and financial or recovery records, the record of what an account spent on models among them, and the payment service's record of a customer who ever paid, and the system states plainly what remains ([requests about personal data](../product/policies/privacy-and-data.md#requests-about-personal-data)).
- Derived copies (open inspection, captured diagnostics, pending exports) are disposed of before erasure is reported complete, and a queued or in-flight export cannot restore erased content. While disposal is uncertain, inspection stays closed.
- The copies that durable execution holds, its histories and the large payloads stored beside them, are not deleted together with a story. They stay encrypted and lapse within the [bound](#bounds) `(not built)`; erasure does not promise immediate physical deletion of every infrastructure copy.

- What a story's illustration is to show may be sent to an outside supplier of images, but only to a host that keeps nothing of it and does not collect what it is sent. While nobody but the owner uses live illustrations, the supplier's own check of what is sent and what comes back is enough. Live illustrations stay disabled until a supplier is chosen that meets this.

> **Needs clarification:** whether the illustrations of other people's stories need a check beyond the supplier's own. Nobody but the owner gets live illustrations until that is decided.

## Invariants

- **No private content in ordinary telemetry.** Logs, metrics, traces, worker events, operator reports and verification receipts never contain story or account content, prompts, instructions, messages, model output, tool inputs or results, raw requests, headers, URLs carrying identifying markers, query strings, SQL or its parameters, exception messages, credentials, or user identifiers. They carry bounded identifiers, sizes, digests and outcome labels. The text of an evaluation run is the one exception, in one place, as the next rule says.
- **The text of an evaluation run may be kept in the development Phoenix.** An evaluation run is a run of the Storyteller, with a scripted or a real model, on a premise that was invented for it, with no participant. What it read and wrote may be kept in full in the [Phoenix of a development checkout](../../infra/platform/observability/phoenix/REQUIREMENTS.md), also when a real model wrote it, and in no other telemetry `(not built)`. A run that holds anything that a participant wrote or owns (a story, a Library document, a prompt, a Storyteller profile, account details) is not an evaluation run, and its text reaches no telemetry, Phoenix included.
- **No private data in keys.** Cache keys and other derived identifiers never contain credentials, private text or email addresses.
- **Omission grants nothing.** A body omitted from a trace or diagnostic grants no right to read the stored body.
- **No payment details.** No unit receives or stores card or payment-method details, and Billing keeps no email, name or address of a payer: the payment service holds them, and Billing keeps only its identifiers and statuses ([customer payments](financial-integrity.md#required-behavior)).
- **Erasure is not undone.** No replay, carried-forward save, recovery or later read restores erased text, and settlement never depends on erased content.
- **Telemetry never blocks erasure.** Unavailable observability never holds an erasure pending.

## Bounds

- **Limit:** 7 days after a story is erased, no history and no stored payload of durable execution holds anything of it. The two lapse side by side, so the bound covers both together, with an execution that was still running and the time the deletion itself takes. The periods are declared by the [Temporal platform](../../infra/kubernetes/platform/temporal/REQUIREMENTS.md#required-behavior) (TMP-3) and the [object storage platform](../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md#required-behavior) (OS-8), and the [Worker](../../apps/worker/REQUIREMENTS.md#roles) writes no story in staging or production without them (WRK-67 to WRK-70). `(not built)`
- **Limit:** 40 days after something is erased, no backup of the database holds a copy of it, neither in its own table nor in a history of durable execution, which may itself last the 7 days above. The records that stay are not erased. The [PostgreSQL platform](../../infra/kubernetes/platform/postgres/REQUIREMENTS.md#bounds) (PG-20) keeps it. `(not built)`

## Not required

- Export formats and legal deadlines: undecided (below).
- Sharing a story beyond its participants: not part of the product ([privacy and data](../product/policies/privacy-and-data.md#not-required)).

> **Needs clarification:** the data lifecycle policy is undecided in the product ([privacy and data](../product/policies/privacy-and-data.md#requests-about-personal-data)): how a request to see, correct, export or delete personal data is verified and by whom it is invoked, in what form data is handed over, whether durable execution evidence kept for a story's lifetime goes with the story, and whether a participant can delete a single story themselves, or asks for it. Until it is decided, the only erasure that any unit exposes to a caller is that of a deleted account, and deferral is no exemption: the decision is required before external participants are onboarded or personal data is materially processed.
