# The documents of this project

**Owns:** the types of product page that only this product has, and the pages under `docs/` that break a statement today. **Does not own:** what every page must be ([documentation requirements](../../docs/REQUIREMENTS.md)).

## Further types of product page

They stand beside the types of [DOC-11](../../docs/REQUIREMENTS.md#required-behavior), under the same statements, and use the requirement-set headings (DOC-13).

| Type                      | Answers                                           | Contains                                                                                                                  | Must not contain                                            | Location                |
| ------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------- |
| Story specification       | What holds in every story, whatever its surface?  | One area of the story model: required behavior, invariants and bounds, independent of any screen                          | Presentation, layout, Storyteller prose quality, mechanisms | `story/<area>.md`       |
| Storyteller specification | What must the Storyteller do, refuse and achieve? | One behavior area: permitted and forbidden actions, quality criteria, memory behavior, creative controls offered to users | Prompts, model routes, provider choices, tuning method      | `storyteller/<area>.md` |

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
