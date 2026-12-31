# The documents of this project

**Owns:** the types of product page that only this product has, what the general requirement sets serve here, and the pages under `docs/` that break a statement today. **Does not own:** what every page must be ([documentation requirements](../../docs/REQUIREMENTS.md)).

## Further types of product page

They stand beside the types of [DOC-11](../../docs/REQUIREMENTS.md#required-behavior), under the same statements, and use the requirement-set headings (DOC-13).

| Type                      | Answers                                           | Contains                                                                                                                  | Must not contain                                            | Location                |
| ------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------- |
| Story specification       | What holds in every story, whatever its surface?  | One area of the story model: required behavior, invariants and bounds, independent of any screen                          | Presentation, layout, Storyteller prose quality, mechanisms | `story/<area>.md`       |
| Storyteller specification | What must the Storyteller do, refuse and achieve? | One behavior area: permitted and forbidden actions, quality criteria, memory behavior, creative controls offered to users | Prompts, model routes, provider choices, tuning method      | `storyteller/<area>.md` |

## What the general requirement sets serve here

Their promises link the project page, because they hold in every project. These are the exact places in this one.

| Promise        | Serves here                                                                                                                                                                                                                                                                                                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AH-P2          | [Commands can be discovered, and an engineer needs no private knowledge](../../docs/system/engineering-environment.md#engineering-system)                                                                                                                                                                          |
| AH-P3          | [One owner for each fact](../../docs/system/engineering-environment.md#invariants), [where requirements live](../../REPOSITORY-STRUCTURE.md#where-requirements-live)                                                                                                                                               |
| AH-P4          | [Only the owner lands on `main`](../../docs/system/engineering-environment.md#engineering-system), [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials)                                                                                                                     |
| AH-P8          | [One way to do each recurring thing, and a person can follow what lands](../../docs/system/engineering-environment.md#engineering-system)                                                                                                                                                                          |
| DOC-P1, DOC-P6 | [Where things live](../../REPOSITORY-STRUCTURE.md#3-root-and-permanent-document-zones), [readable by an engineer new to the code](../../docs/system/engineering-environment.md#purpose)                                                                                                                            |
| DOC-P8         | [Operators inspect before they change anything](../../docs/product/policies/operator-authority.md#acting), [bound to an explicit target](../../docs/system/observability-and-operability.md#infrastructure-lifecycle), [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials) |

## Pages that break a statement

Each of these is a page that breaks a statement; the statement stands. Decides: whoever owns the page.

- **DOC-26:** the [building blocks](../../docs/architecture/building-blocks.md) leave out five packages: `ai/images`, `ai/model-execution`, `commerce/billing`, `commerce/pricing` and `web/billing`. A newcomer does not learn from them where a payment or a model call is handled.
- **DOC-35:** the same page says that six web packages have no README yet and points to the risks. All of them have one, and the risks say nothing about it.
- **DOC-26:** three entries of [risks and debt](../../docs/architecture/risks-and-debt.md) name no work item or decision that addresses them: erasure, the preview stream and how the performance bounds are met.
- **DOC-27:** the building blocks link no README for PostgreSQL, Temporal, object storage and Redis.
- **DOC-39:** seven older choices, listed in the same [risks and debt](../../docs/architecture/risks-and-debt.md), have no record.
- **DOC-6:** the [documentation router](../../docs/README.md) states rules of its own: that code cannot override the specifications, and that decision records are immutable.
- **DOC-23:** the [engineering environment](../../docs/system/engineering-environment.md) names tools and their commands in most of its requirements, such as GitHub, TanStack Query and `pnpm check:trace`. The [infrastructure lifecycle](../../docs/system/observability-and-operability.md#infrastructure-lifecycle) names Helm and Docker Compose, [financial integrity](../../docs/system/financial-integrity.md) Stripe, and [security boundaries](../../docs/system/security-boundaries.md) Kind, Docker and Kubernetes. For the first page the way out is not obvious, because the tools are its subject. Decides: the tech lead, whether its details move to a set of the engineering tools.
- **DOC-64:** the guide to [observing the local system](../../docs/guides/development-observability.md) tells what a checkout from before a certain date still contains.
