# Wave VI | Independent review record

**Purpose:** historical evidence of the independent reviews of Wave VI central design revisions. The verdicts are bound to the revisions they reviewed. They do not certify later revisions and are not contracts; current proposals live in [CONVERGENCE](../CONVERGENCE.md) and the dossier candidates.

**Reviewer and persistence:**
- Reviewer: ChatGPT, read-only, relayed to the repository by the owner in chat.
- Persisted by: the central design coordinator (Claude Code).
- The findings are summarized faithfully with the reviewer's own severities and IDs where the reviewer gave them. "Current disposition" states where each finding stands in the current candidate. It is the custodian's account, not the reviewer's.

## Pass 0: preparation, 2026-12-05

- **Reviewed:** [`8694e7ba4`](https://github.com/DenisSkulovic/offscreen-rpg/tree/8694e7ba438ac3a91d55be4a6ef1caf8f9dae5f8/work/designs/committee/first-playable).
- **Verdict:** accepted the preparation as the starting point for the investigations, not as ratified contracts or decisions.

| Finding | Summary | Disposition at the time |
| --- | --- | --- |
| H1 | Lost-response recovery recommended resubmitting the launch | one status read by the same launch identity, explicit Check status, never resubmission |
| H2 | The initialization checkpoint needs a real lifecycle design | CF-1 opened for CAM, DUR and FSX |
| H3 | Funding and dev Start example incomplete | CF-11 opened for DUR and FSX |
| H4 | Post-settlement inspection vs working-file cleanup | CF-5 opened; retention needs owner approval |
| M1 | Absence of idempotency overstated | WVW-04 `story_receipt` acknowledged |
| M2 | Progress persistence may duplicate evidence | CF-4: inventory existing evidence first |
| Other | Commit omitted backlog, PLIB and catalog edits | fixed in the correction commit |
| Other | Four tracks; LWP and DWB with one designer; SCP creative weakness; vertical slices | adopted as organization and mandates |

## Pass 1: central convergence, 2026-12-06

- **Reviewed:** [`a86e04ecc`](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/committee/first-playable/CONVERGENCE.md) and the six E2 candidates at that revision, plus a change audit of `5b257e62d..a86e04ecc`.
- **Verdict:** do not approve the ten requested decisions as a batch; hold design ratification; preserve most of the work. The change audit found no wholesale product demolition. It found choices of simpler-looking mechanisms that were declared converged before their consequences were understood, concentrated in DUR.

| Finding | Severity | Summary | Current disposition |
| --- | --- | --- | --- |
| Temporal content boundary | High | "History carries ids and digests only" is not established: the tested specimen passes `StepRequest`, `StepObservation` and `ToolOutcome` content through Activities. Failures can disclose content | DUR candidate §2–3, §9: content crosses Activities, with encrypted payloads and failure attributes; payload size, erasure and versioning open (DUR-INV-1) |
| DUR narrowing | — | Codec, external storage, transfer, continue-as-new, reset, the Worker Versioning comparison and Usage-owned Run binding were narrowed without disclosure | DUR candidate §6, §9: all restored as obligations |
| H-04 opening can strand | High | Production funding-hold recovery has no endpoint (`opening-start` was dev-only) | CONVERGENCE §1.3: `opening-start` serves dev and production recovery |
| H-05 paid-result custody | High, evidence-gated | Three failure windows; same-Run late Activity fencing | DUR candidate §7.2, with a fence epoch |
| H-06 receipt-first interface | — | A claim-then-complete export can leave an incomplete receipt | CONVERGENCE §2: no claim API; see pass 2 |
| H-07 retention and content table | High for the storage contract | Global content addressing creates a cross-story lifecycle; a 64 MiB cap must not truncate authoritative records | CONVERGENCE §4: per-story content; no numbers before measurement; authoritative records never truncated |
| Home | High | Recency-based Continue contradicts the product contract | CONVERGENCE §8: the canonical rule, no decision |
| Profile defaults | High | Typed profile defaults were removed without approval | CONVERGENCE §5: profiles contribute typed defaults; no application taste defaults |
| Usage composition | High | Trusted money mutations are deliberately not exported | DUR candidate §5: Usage-owned composition subpath |
| Retention numbers | High | Chosen without the measurement the owner direction requires | CONVERGENCE §4.4 |
| Object-storage rationale | — | Misleading: delete is missing from our abstraction, not from object storage | CONVERGENCE §4.3 |
| Body bound arithmetic | — | One 500-unit field omitted | FSX candidate: 256 KiB |
| Two-second reconcile per connection | — | Potentially redundant polling | LWP candidate |
| Frontend package merge | — | Not compared | FSX candidate: original split kept |
| Decisions framing | — | Several decisions were engineering problems passed to the owner | CONVERGENCE §8 |

## Pass 2: corrective record and constructed Stories source, 2026-12-06

- **Reviewed:** `main` [`cb38bcaea`](https://github.com/DenisSkulovic/offscreen-rpg/blob/cb38bcaeab1b45b0cb7bf0fe8f1fda319d21efaf/work/designs/committee/first-playable/CONVERGENCE.md) (the R1 correction layer) and `implementation/domain-wave-v` `99bc9b8db` (`packages/domain/stories/src/stories/create-story.ts`, `identity.ts`, `index.ts`).
- **Verdict:** a substantially better response. Do not ratify the six designs, and do not restart all six investigations; let DUR continue. The remaining uncertainty is concentrated in durable execution and financial composition.

| Finding | Summary | Current disposition |
| --- | --- | --- |
| Incomplete launch identity | The Stories receipt compares title, profile, direction and references only, not consent, quote, opening policy or settings | CONVERGENCE §2.1: Story Play command receipt with the complete launch intent |
| Lock ordering | The finance lock first does not by itself order later payer, actor and resource locks | CONVERGENCE §2.2: canonical class order made explicit; native proof 10.1 |
| Status recovery | `deriveStoryId` is not exported, and deriving an id proves neither admission nor current authority | CONVERGENCE §2.2: status reads the command receipt, then current authority |
| `runTurn` consumes content | Rebuilding context inside an Activity does not let an unchanged Workflow-hosted loop run on ids only; beware rebuilding Temporal in PostgreSQL | DUR candidate §3: per-step ids-only options rejected; native shape with encryption |
| Audit granularity | Per-preview-batch audit was reduced to per stream session without approval | DWB candidate: per-batch audit restored |
| Correction layering | Corrections sat in an override section | Consolidated in place (this revision) |
| Direction-level views on decisions | Home: keep the contract. Accept: restricted dev inspection, draft retention, story-lifetime principle with measured limits for optional evidence, sponsored funding direction (financial design still needed), open-world default for original worlds, temporary deferral of the three mechanics controls with semantics intact, and editorial review of the catalogue | reflected in CONVERGENCE §8 recommendations |

## Review D: starter catalogue, creative and editorial, 2026-12-06

- **Reviewed:** `main` [`18005f5e3`](https://github.com/DenisSkulovic/offscreen-rpg/tree/18005f5e3/work/designs/open/starter-content), `CATALOGUE.md` and the SCP candidate.
- **Reviewer:** a fresh-context design-challenger agent with no authoring context, launched by the coordinator. It is independent of the author's context, not an independent human or a different model vendor.
- **Verdict:** REVISE AND RE-DEFEND. Two High, five Medium, five Low. Nothing was run; every quality claim is editorial judgement.

| Finding | Severity | Summary | Current disposition |
| --- | --- | --- | --- |
| 1 | High | Three profiles had identical typed defaults; the Novelist and Observer were barely separable | catalogue: values derived from each profile's own sentences, unset where the text does not settle them; a distinguishing-behavior sheet names what each profile owes against its closest neighbour |
| 2 | High | `cultivate` silently granted initiative to three profiles, while the text said none granted anything | catalogue: only the Chronicler cultivates; the Novelist keeps its conditional offer as guidance under `respond`; the preamble names initiative as a permission and states that campaign direction overrides it |
| 3 | Medium | `balanced`, `comic`, `panoramic` not grounded in the prose | removed or replaced by values traceable to the text |
| 4 | Medium | Prepared invention recommended at the maximum in all five domains; no locks stated | catalogue: per-domain ceiling and recommendation table, `broad` only for characters and history, recommendation one step below; no locks, with the reason |
| 5 | Medium | The Absurdist profile embedded the `lagoon-union` premise | example replaced |
| 6 | Medium | Profile and skill duties overlap; skills lack examples | division of labour stated; one neutral contrast example in `compose-passage` and `offer-intentions` |
| 7 | Medium | Stored intentions mixed writer instructions into player commitments | intentions normalized to commitments only |
| 8 | Low | START.md meta slip; tide timing | fixed; discriminator recomputed |
| 9 | Low | Intentions all lean toward the mystery | the third option explicitly declines it |
| 10–12 | Low | Prepared experience has a human caretaker; name collisions unsearched; release machinery weight | accepted: templates carry non-human subjects; no clearance is claimed (SCP §6); machinery is engineering scope for review B/C |

Re-defence is due on the revised catalogue.
