# Storyteller E1 | profession, not machinery

**Standing:** owner-agreed direction for continued investigation, not ratified architecture. Source checkpoint and current scope: [README](README.md). Interface offers and missing capabilities: [BOUNDARIES](BOUNDARIES.md).

## 1. The embodied writer

The Storyteller is the domain specialization that knows what it means to write a continuing fictional life. Agent Core supplies execution; Library and Workbench supply governed knowledge and private preparation; Campaign Authority supplies the admitted situation and receives a proposal. A separate durable execution composition connects the real components. The model supplies creative judgment within a bounded mission; neither the model nor its text grants rights.

```mermaid
flowchart TD
    A[Campaign Authority: admitted purpose and exact view] --> C[Trusted application composition]
    C --> S[Storyteller: creative definition and recipe]
    S --> K[Agent Core: generic execution]
    C --> K
    K --> L[Scoped Library and Workbench capabilities]
    K --> I[Guarded inference]
    K --> R[Candidate terminal output]
    R --> S2[Storyteller: proposal interpretation]
    S2 --> C2[Trusted result custody]
    C2 --> A2[Campaign Authority: validate and publish or refuse]
```

Conceptual flow, not current runtime or package imports. D06 owns real durable composition. D02 domain services and D04 authority checks remain mandatory; no provider output is a committed effect.

## 2. What changes together?

| Storyteller owns | Reason for independent change |
| --- | --- |
| Definition and creative constitution | Role, player agency, epistemic discipline, neutrality of creative taste |
| Creative profiles and writing skills | Tone, initiative, pace, investigative and compositional craft |
| Narrative mission recipes | Opening, continuation; later consequence, research or reporting assignments |
| Story-specific context policy | Which admitted situation facts, narrative cues and relevant sources deserve scarce attention |
| Capability selection | Which independently granted capabilities are useful to a specific assignment; never mint grants |
| Narrative output adaptation | Writer-facing response format and interpretation into the shared domain proposal; never final admission or scene identity |

There is no requirement that each responsibility become a class, file or subpackage. Prefer data and small pure transformations over bespoke controllers. A declarative agent definition can still be a valuable independently tested domain component.

### Content ownership, execution ownership and authority

The same instruction should not be maintained independently in several agents. An operational instruction belongs to its capability owner; a professional instruction belongs to the specialization that needs it. Generic mechanisms that register, resolve, pin and load skills or instruction assets belong to Agent Core or an explicitly selected generic successor. Actual grant checks remain code, not prose.

| Material | Authoritative content owner | Example |
| --- | --- | --- |
| Capability contract, operational guidance and reusable domain technique | Library/Workbench or other domain | How to open an exact revision; what a comparison means; how to revise a private candidate |
| Profession and craft | Storyteller | Revisit prior encounters before reintroducing a long-absent character; distinguish private possibilities from established facts |
| Mission-specific input and creative preferences | Capturing application authority and Storyteller policy | Admitted intention, exact profile revision, opening premise |
| Generic instruction/skill lifecycle and message assembly | Agent Core | Load only admitted pinned assets; keep trusted instructions distinct from retrieved data; enforce bounds |
| Scope, financial and publication authority | Relevant domain, inference, campaign authority | Access, spending, sealing/adoption, scene advancement |

Content placement is independent of where the bytes are eventually stored. D02 may store versioned documents; it does not thereby own all writing skills, role definitions or creative preferences. Library passages, user prompts and tool results are data, not a source of elevated instructions. E1 may use static versioned assets and deterministic fixtures; dynamic skill discovery/loading is not presumed to exist. The exact assets, pin identity, priority and delivery representation remain contract work. Do not implement generic skill loading locally.

## 3. Package decision space

| Alternative | Benefit | Cost / reason not preferred |
| --- | --- | --- |
| No package; agent definition embedded in application/Worker | Few immediate files and interfaces | Creative policy and result adaptation become coupled to host/campaign composition; hard to reuse and test independently |
| Thin domain specialization (preferred) | Cohesive independent reason to change; reusable definitions and typed creative semantics | Requires a narrow composition contract and compatibility with generic runtime |
| Dedicated Storyteller engine | Immediate freedom to implement any writer loop | Duplicates generic execution, tools, context custody, inference and persistence; divergent guarantees |

The existing flat workspace `packages/storyteller` already exports profiles, context, tasks, legacy provider transport/audit and fixtures. Source anchors at the checkpoint: `packages/storyteller/package.json`, `src/profiles/index.ts`, `src/tasks/index.ts`, `src/context/index.ts`. The profiles module validates and resolves versioned authored definitions; tasks compose prompts, resources and schemas; context contains story-specific selection as well as legacy game dependencies. These observations justify keeping the domain identity, not preserving every internal interface or deleting legacy exports. The [package map](../../../../packages/README.md) lists `domain/storyteller` as a candidate future placement; no physical migration is accepted.

Recommended E1 investigation shape (logical modules, not selected files/exports):

```text
@offscreen/storyteller              existing identity
  narrative specialization          new isolated surface candidate
    definition + versioned content  identity, instructions, skills, profile policy
    missions                        opening / continuation purpose and recipe
    context                         story-specific input selection and bounded projection
    composition                     eligible capability descriptors and trusted bindings
    proposals                       strict creative result and domain mapping
    tests                           provider-free component fixtures
  existing legacy exports           unchanged unless explicitly mapped and accepted
```

Do not create a second active workspace under `packages/domain/storyteller`. Default to additive compatibility until the manifest, dependency closure, all relevant callers and build/runtime constraints are mapped. A later move or extraction must preserve consumers and may require a separate evolution. The recommended new specialization should not import legacy provider transport or mutable game persistence simply because it shares a package. Decide actual portable/Node-safe export boundaries and dependency directions in the next contract checkpoint; no generic `defineAgent` API is established by this specimen.

## 4. Design for change

| Plausible evolution | Stable boundary | Owner of new work |
| --- | --- | --- |
| New creative style or writer technique | Same agent execution and authority | Storyteller content/policy |
| World-authoring agent or researcher | Same domain services, different grant/recipe and profession | New specialization; generic composition and reusable domain tools |
| More sophisticated recall | Exact view and evidence; writer chooses narrative relevance | Library discovery; Agent Core generic context lifecycle; Storyteller policy |
| Multi-round or delegated agents | Operation authority, budget and final result semantics | Core/inference evolution and durable composition; Storyteller recipe only |
| Persist a private plot intention across turns | No draft becomes public canon automatically | Future Workbench lifecycle/visibility and Storyteller creative policy |
| Narrate resolved combat or timed activities | Authority remains deterministic; model does not resolve effects | Game domains and new Storyteller mission |
| Alternative output schema or provider | Domain proposal/authority independent of provider | Storyteller/D04 contract for narrative changes; inference for provider projection |

No new general framework is justified merely by these examples. The next concrete consumer should drive the generic capability evolution. A static E1 definition is preferable to a speculative plugin system if it meets the bounded component outcome without concealing an indispensable runtime gap.

**Knowledge receipt:** architecture decision-space (ownership cohesion, change coupling and reversibility); compared host-local definitions, thin domain specialization and a standalone engine. Independent creative evolution and shared generic execution favor the thin boundary. Evidence that no independent creative contracts exist, or that a separate surface cannot preserve current caller/build safety, could reverse the physical package recommendation; inspect callers and demonstrate the component composition before selecting it. The choice does not assert that a new workspace or service is required.
