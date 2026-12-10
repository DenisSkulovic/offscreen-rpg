# Operator back office | deferred design proposal

**Standing:** deferred by the owner on 2026-12-10, during the product specification restructure. Proposed operator workspaces never accepted; not selected; no queue change.

## Product intent

A production back office for people who run Storyhand beyond its makers: a grant catalog and delegated access modes, an action lifecycle with request, approval and execution, a personal command center and insights, a 360 view of an account and its stories, live operations for rules and Storyteller releases, commercial actions, and tiered AI investigation.

## Why it is deferred

The owner decided the admin specification holds only accepted intent: the operator jobs and personas, operator authority principles, the first operator release and workspace visibility. Everything here was proposed and never accepted.

## Activation

When Storyhand is operated in production by staff beyond the makers, or when a specific operator job cannot be done with the accepted surfaces. Each part returns as a requirements change to the admin specification.

## Recorded legacy text

The sections below are the legacy product specification text the harvest ledger of the product specification restructure (closed 2026-12-10, kept in Git) sends here, copied whole. They use the legacy vocabulary (player, game, campaign) and describe a product shape the specification no longer has. Links to legacy pages are reduced to their text. Where only part of a section belongs here, the whole section is copied and its ledger row names the part.

### `admin/README.md`: Future historical game and configuration exploration (Proposed, 2026-11-22)

Staff will eventually need to inspect what a player's game looked like at a past point. That experience is **Proposed** and is owned by four bounded backlog Changes. It extends the existing Player 360, Gameplay & Worlds and AI & Engineering _jobs_. It does **not** introduce another Admin architecture or confer raw-content permissions.

| Proposed capability                                                             | Owning Change                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scene history and game state                                                    | [ADI01 scene history/game state](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/changes/backlog/experience-admin/2026-11-22--adi01-scene-history-game-state-explorer/CHANGE.md)                             |
| Historical Library files and diffs                                              | [ADI02 historical Library files/diffs](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/changes/backlog/experience-admin/2026-11-22--adi02-historical-library-explorer/CHANGE.md)                             |
| Historical effective model, entitlement and configuration                       | [ADI03 historical effective model/entitlement/configuration](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/changes/backlog/experience-admin/2026-11-22--adi03-effective-policy-history-explorer/CHANGE.md) |
| Safe re-admission after changed plans or retired models (**non-Admin runtime**) | [CFG03](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/changes/backlog/policy-finance/2026-11-22--cfg03-resume-policy-eligibility-and-portability/CHANGE.md)                                                |

Adjacent owners stay separate: [AI03](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/changes/backlog/agent-runtime/2026-11-22--ai03-staff-agent-context-inspector/CHANGE.md) owns model-visible request/thread inspection, and [CFG02](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/changes/backlog/policy-finance/2026-11-22--cfg02-admin-policy-management/CHANGE.md) owns future policy editing.

The scene is the chronological player-facing unit, not a chapter, not one Workflow, and not always one model request. Historical Library availability, exact model-visible context and actual effective mission policy are three distinct evidence surfaces. All are metadata-first and capability scoped. Product, Support, Engineering and Business roles require individually authorized projections, not universal access.

### `admin/ai-engineering-and-investigation.md`: (opening)

**Owns:** how staff explain a Storyteller task: what was admitted, what was attempted, what committed, what the player saw, and what it cost.

**Status:** proposed workspace, 2026-11-14. Some redacted diagnostic reads exist from the Admin and observability slices. Those reads are not this workspace, and they are not a production grant to open raw prompts. No observability implementation, storage scheme, provider policy or alert threshold is selected here (illustrative examples).

An investigator explains a task through role-scoped evidence in disclosure tiers. Each tier is a separate grant, and nothing is inferred from missing data. An incident review is staff diagnosis of the task, not a replay of the player's game.

### `admin/ai-engineering-and-investigation.md`: Units that must keep their names

The console must describe the runtime that actually ran. It must not draw an agent loop because a target document expects one. The selected target is a bounded task inside the living-world loop. The landed prototype may be narrower. Both facts stay visible.

| Unit                    | Is not                                            |
| ----------------------- | ------------------------------------------------- |
| Accepted player command | A model request                                   |
| Mechanical receipt      | A passage or a payment                            |
| Storyteller task        | One model round, or one game hour                 |
| Model round             | The whole turn. A task may have zero, one or many |
| Evidence read           | A free authoritative game action                  |
| Candidate               | A committed world fact                            |
| Validation              | A prose quality score                             |
| Publication             | Mechanical settlement or a provider callback      |
| Cost event              | A successful customer experience                  |
| Incident                | Every exception                                   |

A task can spend money and still fail. A settled mechanical result can still be waiting on narration. A derived report is not the current playable offer. Zero model calls during a quiet authorized activity can be the correct operation.

### `admin/ai-engineering-and-investigation.md`: What "why did this happen?" shows

1. Why the task was admitted, and for which campaign, participant, command or maintenance reason.
2. The captured world, rules, profile, purpose, funding and version.
3. Which evidence was admissible, used, missing or stale.
4. Which model route and rounds actually occurred, including "no further investigation."
5. Proposals, validation, rejection, bounded repair, or abstention, with reasons that are safe to show.
6. The mechanical receipt, if any, and the published passage or report, or an honest blocked/stale publication.
7. What the player experienced, whether play is held, the allowance effect, the provider expense, and any internal diagnostic budget.

Missing instrumentation is **unknown**, not a fictional planning step. An expensive round is not proof of a deep investigation.

#### Disclosure is not one permission

| Tier                 | Contents                                                                  | Grant                                                         |
| -------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------- |
| A. Aggregate         | Attempts, outcomes, delay, cost class, error class. No personal content   | Ordinary operational read                                     |
| B. Scoped summary    | Identifiers, sequence, versions, coverage, redacted outcome               | Task investigation                                            |
| C. Sensitive context | Raw prompts, source passages, participant-private material, model replies | Separate, purpose-limited, audited. **Not** implied by A or B |
| D. Secrets           | Credentials and nonessential secret material                              | Not an Admin debugging view                                   |

Tier C is separate from Tiers A and B. Holding the aggregate or scoped-summary permission, including metadata permission, never opens a raw provider packet or prompt. S3 raw-prompt access in the forensic contract is this Tier C; it is not a production Support grant and not `ai.operation.read`. An engineer with a redacted trace and no private-narrative permission cannot open the prompt, and most failures should be diagnosable without Tier C.

Quality is three lenses, not one fun score: mechanical and source correctness; profile and continuity fidelity; what the player actually reported. A contemplative session is not a failure because it has no combat. A syntactically valid passage that grants an unearned item is a correctness incident.

Provider cost and customer allowance are different ledgers. A sandbox run spends the internal diagnostic budget. It does not reduce a customer's allowance. Unknown or stale spend is not "under budget."

### `admin/ai-engineering-and-investigation.md`: Incident shape

Classify cost overrun, disclosure, rules or canon violation, provider outage, latency, and subjective regression separately. They do not share one responder. An incident review reads role-scoped evidence about the task; it is never a replay of the player's story, and absent data is reported as unknown.

**Normal.** A model route becomes slower and more expensive. One incident names the task types, route and window. Engineering reads evidenced rounds, retries, errors and funding. LiveOps may propose a targeted stop of _new_ dispatch under its own authority. Finance reads exposure. Support sees customer symptoms. Recovery is judged on gameplay outcome, not on a lower HTTP error rate. Stopping new dispatch does not cancel a charge already in flight. A rollback does not unpublish a passage that already went out; repair is a separate action.

**Negative.** Do not replay a timed-out charged call and bill twice. Do not reroll a settled action because narration failed; show the valid receipt and the pending passage. Do not invent tool steps for a one-call operation. Do not treat a quiet hour with no model calls as an outage. Do not copy unredacted story text into a general support note. Do not read a missing metric or an absent trace as zero cost, zero rounds or "nothing happened". Do not turn an incident review into a replay of the player's story.

### `admin/authority-and-governance.md`: (opening)

**Owns:** what a staff member may do, to which subject, for which reason, under which constraints, and which extra approval is required.

**Does not own:** the technical grant schema.

**Status:** proposed operating policy, 2026-11-14, pending owner review of the package catalog. The only built Admin release is local-development Offscreen Control (Admin product); its exact local grants do not accept this catalog as production grants. No production staff grant issuance exists.

This page states three rules. A staff permission is one coherent grant, never a sum of independent actions and scopes. Request, approve and execute are separate acts. Every player-access mode is explicit and attributed.

### `admin/authority-and-governance.md`: A grant is one coherent permission

An effective permission combines staff identity and source of authority, permitted actions and resource family, allowed resource set and environment, contextual limits (purpose, assigned case, quantity, expiry, sensitivity), and any further authorization required.

Composition is the union of intact applicable grants, subject to global prohibitions and current policy. It is not the independent union of every action from one package with every scope from another.

Illustration: package A lets Support grant small compensation only to accounts tied to their assigned cases. Package B lets Analytics view aggregate billing across the company. Holding both must not yield "grant compensation to every account." "Can see a record" plus "can edit a different class of record" never becomes "can edit this record."

Global restrictions, privacy boundaries, separation of duty, explicit account restrictions and resource ownership do not disappear because an employee has a second role. If case assignment is a condition for compensation or sensitive investigation, staff cannot self-assign an arbitrary protected case to manufacture that condition. The one exception is local development: the owner of a checkout may explicitly designate their own account for the few selected local actions. It grants no self-elevation and does not apply to production.

Production authority is not inherited from a laboratory permission. Metadata and private narrative are not equivalent. View, request, approve, execute, repair and export are different verbs. Exceptional access does not silently become permanent.

### `admin/authority-and-governance.md`: Illustrative packages, not a ratified catalog

These names are candidates, not API permission strings and not immutable job titles. The exact catalog remains an owner decision.

| Package                     | Routine access does not include                                     |
| --------------------------- | ------------------------------------------------------------------- |
| Support Intake              | Private narratives, refunds, account repair                         |
| Support Resolution          | Unlimited credits or payment edits                                  |
| Engineering Diagnostics     | Unrestricted personal content or gameplay repair                    |
| Sensitive Evidence Reviewer | Bulk download or persistent universal raw access                    |
| LiveOps Operator            | Arbitrary production code or prompt mutation                        |
| Commercial Operations       | Full staff governance or unbounded refunds                          |
| Growth Analyst              | Individual private story content                                    |
| Trust Investigator          | General customer marketing access                                   |
| Staff Administrator         | Granting one's own privilege increase, or reading all narratives    |
| Security Approver           | Automatically performing every business operation that was approved |

Invite only access the inviter may delegate. Escalation requests a narrow, time-limited capability for one subject and purpose. Do not grant a reusable blanket to solve one case. Revocation terminates privilege and delegated sessions. A pending request by a departed operator must not later execute as if they were still authorized. Staff must not use an administrative role on their own player account through ordinary service flows.

Request, approve and execute are separate. An approval is about a specific proposed effect. Changing the target, amount, content exposure or blast radius invalidates it. The approver does not silently inherit permission to perform the action. A one-person company still needs a recorded emergency path with later review, not a silent bypass.

The access inspector distinguishes not allowed, approval possible, waiting, approved but not executed, and verified completed. A denial must not reveal protected names or even existence to an unauthorized caller.

### `admin/authority-and-governance.md`: Three delegated player-access modes

**View as player** is a labeled preview. It does not send gameplay commands, purchases, destructive account operations, notification acknowledgements or read receipts. It does not counterfeit a preview with disabled buttons over a live session. Protected narrative stays redacted unless a separate purpose-authorized grant exists.

**Assist as player** requires explicit bounded authority for a named account, reason, duration and allowed action subset. The operator remains the attributed actor. Permanent identity, credentials, payment instruments and account deletion cannot be changed merely because the player could change them. A revoked session stops working. Unknown outcome is investigated, not blindly repeated.

**Investigate in sandbox** is an isolated copy or reconstruction. It does not touch live gameplay, commercial allowance, notification, presence, billing or durable world state. Copying a private story does not bypass private-content authorization. Experimental provider spend belongs to internal operations. A sandbox result is evidence for a possible fix, not a preapproved production repair.

### `admin/authority-and-governance.md`: Adversarial results required of any later implementation

- Case-limited grant plus organization-wide analytics read does not create a global grant.
- An employee who can invite staff but cannot grant privileged packages cannot bypass that limit.
- Requesting and approving one's own elevation through two accounts is forbidden.
- Engineering can see task duration without seeing private prompts.
- Support preview of a shared campaign shows only legitimately visible material.
- Revocation during an assisted session refuses the next action.
- Bulk export is denied or separately authorized even if the person may read one customer.
- A material edit after approval requires reapproval.
- Test privilege does not perform a production action.
- Approval success with failed or unknown execution does not claim the customer state changed.

**Negative:** do not treat this proposed catalog as the default staff privilege because it is written here. Do not describe synthetic Support grants as production-ready.

### `admin/charter-and-personas.md`: Product job owners

Five terms stay distinct from each other and from the owner map below:

| Term               | Means                                                             |
| ------------------ | ----------------------------------------------------------------- |
| Persona            | A responsibility pattern                                          |
| Role               | Who is on a shift                                                 |
| Capability package | An illustrative bundle on authority and governance                |
| Case purpose       | The reason a subject is opened                                    |
| Actual grant       | A named permission for one subject, one reason, and stated limits |

This map names the page that owns each product job.

| Product job       | Owner page                          |
| ----------------- | ----------------------------------- |
| Support           | Player 360 and support              |
| Live ops          | Gameplay worlds and live operations |
| Commercial trust  | Commercial operations and trust     |
| AI investigation  | AI engineering and investigation    |
| Command center    | Command center and insights         |
| Operator workflow | Operator workflows                  |

**Negative:** A Support persona example does not grant raw provider prompt access or cross-tenant impersonation.

### `admin/charter-and-personas.md`: Personas and workspaces

A persona is the job a person does on a shift, described by the question they bring to the console. It is intended product: it says what the console must make possible, not what anyone is assigned or allowed. Authority is a separate capability package, and compound roles are not invented in advance. The last column lists what the job name alone must not deliver.

| Persona                | Job and everyday question                                                                        | Must not receive by the job name alone        |
| ---------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| Customer Support       | Resolve an account problem. What is wrong for this account, and what low-risk remedy is allowed? | Private narrative, raw prompts, major refunds |
| Customer Success       | Keep a relationship moving. Where is it stuck?                                                   | Enforcement files                             |
| Engineering            | Explain what an operation did. What did it actually do?                                          | Trust sanctions, ledger rewrites              |
| Game Design / LiveOps  | Own behavior in the live game. Which behavior is live, for whom?                                 | Unreviewed production prompt edits            |
| Product                | Understand arrival and departure. How do people arrive and leave?                                | Private story text                            |
| Finance / Revenue      | Account for money. What is owed, charged and exposed?                                            | Game-state edits                              |
| Marketing / Growth     | Decide offers. Who may be offered what?                                                          | Individual narratives as a targeting list     |
| Trust & Safety         | Judge restrictions. Is this a fair, evidenced restriction?                                       | Commercial refunds, universal story browsing  |
| Security / Staff admin | Govern access. Who can do what, and who did it?                                                  | Self-erasure of the audit                     |
| Leadership             | Watch health. Is the service and the business healthy?                                           | An implicit superuser                         |

A workspace is where a job's questions are answered. Each names what it must not become.

| Workspace           | Question it answers                                   | It must not become             |
| ------------------- | ----------------------------------------------------- | ------------------------------ |
| Command Center      | What needs _my_ attention?                            | Every department's chart wall  |
| Players & Accounts  | Who is this, and what is effective now?               | The billing or story owner     |
| Support & Cases     | Who owns the response, and is it resolved?            | Notes with no evidence         |
| Gameplay & Worlds   | What happened in this story, and why?                 | An unbounded world editor      |
| AI & Engineering    | What did the model work do, and where did it fail?    | An infrastructure root console |
| Live Operations     | Which behavior is active, and what can change safely? | An unreviewed prompt editor    |
| Commercial          | What is owed, granted, consumed and charged?          | A payment processor            |
| Growth & Insights   | How do players arrive, activate and stay?             | A private-story browser        |
| Trust & Privacy     | Is a report or data request handled fairly?           | Universal secret access        |
| Access & Governance | Who can do what, and who did it?                      | A standing superadmin          |

Workspaces share subjects, identifiers and status words. A deep link does not grant permission. Global search must not leak a record the operator cannot open, including by suggestion or count.

### `admin/command-center-and-insights.md`: (opening)

**Owns:** the shift-start surface for a multi-role employee, and the analytical vocabulary for arrival, activation, value and experiments.

**Status:** proposed, 2026-11-14. These are not live dashboards, and the page does not claim exhaustive current analytics. Portfolio demos are not this product. No widget framework, search index, realtime transport or numerical target is selected.

The home and the insights views are scoped jobs. The home answers what needs this employee's attention, composed only from the sections their grants allow. Insights answer how people arrive, activate and stay. Neither is a monitoring wall over staff or players, and neither treats a chart as a cause.

### `admin/command-center-and-insights.md`: A home for my work, not a panopticon

Command Center is a work queue, not a surveillance surface and not an exhaustive analytics page. It answers what needs this employee's attention now, and it composes only the sections their grants allow. It does not watch staff or players, and it does not claim to show everything the business knows.

| Role on this shift | The home may show                                                                     | It does not show                        |
| ------------------ | ------------------------------------------------------------------------------------- | --------------------------------------- |
| Support            | Assigned cases, escalations, overdue responses, known incidents that affect customers | Another team's raw charts               |
| Engineering        | Live incidents, relevant execution failures, recent releases                          | Customer payment credentials            |
| LiveOps            | Active configuration, experiments, quality signals, scheduled interventions           | An edit button that skips review        |
| Finance            | Billing exceptions, unusual grants and refunds, cost anomalies                        | Private narrative                       |
| Growth             | Activation, cohort movement, campaign outcomes the operator may see                   | A tiny segment that identifies a person |
| Leadership         | Business health, reliability, retention, spend, exceptional risk                      | An implicit approve-anything control    |

Overlapping grants add sections. They do not recombine into a stronger action. A card cannot skip approval because it is on the home screen. One incident with many affected players stays one incident, with customer work linked underneath. Unassigned urgent work stays on a responsible queue. A calm period may be an empty home.

#### Freshness and search

Freshness and search are scoped jobs too. A delayed aggregate is labeled delayed, not live. An unknown or missing metric is unknown, not zero, and no inference is drawn from its absence. Saved searches, recent items and pins re-check access after revocation. A link from a coworker does not reveal a protected record through a search suggestion. Global search is specified on the charter.

**Normal.** The morning after a provider incident, Engineering opens one incident from the home. Support opens the customer cases tied to that same incident. Each person sees the fields their grant allows.

**Negative.** A second role widens the home and does not mint a new power. A restricted Trust case appears only as a safe item, without the complainant. A prominent status card does not invent a healthy number from a missing upstream.

### `admin/command-center-and-insights.md`: Growth and insights

Growth & Insights is the analytical job: explaining how people arrive, activate, convert and stay. It is scoped to aggregate evidence. A chart is not a cause and not permission to read a story.

Person, account, campaign and activity are different units. Paying-customer acquisition, active paid relationships, renewal, cancellation, behavioral absence, refund rate and a quality-adjusted view are different metrics. Churn from a cancelled subscription is not churn from a quiet week. No 7-day or 30-day policy and no success target is accepted here. An illustrative retention number does not become product policy. Every chart states population, basis, source, window, freshness and gaps.

An uplift after a release may be seasonality, mix, a promotion, or a quality change. Show assignment, windows, comparability and sample size. An underpowered experiment is not "zero impact." A correlation is not a cause. There is no universal enjoyment score.

| Set                | Means                                  | Does not mean                          |
| ------------------ | -------------------------------------- | -------------------------------------- |
| Analytics cohort   | Who is in a reporting population       | They may be emailed or discounted      |
| Experiment cohort  | Who was assigned and actually exposed  | Intended percentage equals exposure    |
| Promotion audience | Who may receive a commercial offer     | They are in the analytics cohort       |
| Contact audience   | Who may be messaged on a named channel | They may be targeted from a Trust file |

A shared campaign is not a set of independent per-account rule experiments. Two participants in one world do not follow conflicting mechanics because a growth test assigned them differently. Growth proposes and analyzes. LiveOps activates a game version. Commercial owns the offer and the grant economics. Trust constrains targeting and contact.

Tiny segments can identify someone. Use a minimum group size, protected dimensions and a separate export grant. Private text and another participant's identity do not leak through a filter.

**Normal.** New players abandon during first story setup. The chart is an activation population with a defined window. A shorter Storyteller recipe that saves money is reported beside continuity and complaint signals, not as an automatic win. A promotional trial names eligibility, exclusions and a funding ceiling before anyone is awarded.

**Negative.** A dormant player's return is not proof the last message caused it. Mixed payer and participants are not one "account value." A player in an analytics cohort is not eligible for a discount or a risky mechanic. Growth cannot read Trust allegations as a targeting list.

### `admin/commercial-and-trust.md`: (opening)

**Owns:** how staff explain money, allowances and privacy, and which of those actions stay conditional.

**Status:** proposed, 2026-11-14. Owner review is still required, and legal review is still required before a privacy or enforcement workflow is operational. Nothing on this page is a production grant to refund, export, delete or read private narrative, and no production billing or LiveOps capability is asserted (illustrative examples).

Two mandates live here with two evidence audiences: commercial operations (money and allowances) and trust and privacy. Within commercial operations, entitlement, funding, usage and external payment or refund are separate objects with separate histories.

Companion: Player 360, authority.

### `admin/commercial-and-trust.md`: Commercial objects that must stay distinct

Commercial Operations answers who was promised what, whether it is available now, what was consumed, who is responsible, and what it cost the business. Settlement and payment credentials may stay with a provider; Offscreen owns what a player may do in the game.

| Concept              | Meaning                                                | Do not confuse it with                                 |
| -------------------- | ------------------------------------------------------ | ------------------------------------------------------ |
| Offering and version | The promise at a point in time                         | Today's catalog rewriting an old contract              |
| Payer                | Who is commercially responsible                        | The player, the character, or every participant        |
| Subscription status  | Provider billing lifecycle                             | Effective game access                                  |
| Entitlement          | A named capability for a beneficiary                   | Remaining allowance                                    |
| Grant / allowance    | A bounded consumption source, window and expiry        | Fictional gold, a wallet, or a provider invoice        |
| Usage                | Reservation and consumption of an admitted activity    | A queued request, a model attempt, or a published turn |
| Adjustment           | A new compensation or correction record                | Overwriting the original history                       |
| Refund               | A money movement with external confirmation            | "Request accepted"                                     |
| Provider expense     | Model or infrastructure cost                           | A successful player-facing result                      |
| Internal budget      | Company exposure for trials, promotions or diagnostics | A contractual entitlement or a game rule               |
| Restriction          | A separate stop on account, campaign or dispatch       | Proof the customer was never paid                      |

Four of these are the core separation. **Entitlement** is the named capability a beneficiary holds. **Funding** is the allowance or internal budget that pays for use. **Usage** is the reservation and consumption of an admitted activity. **External payment or refund** is the provider-side money movement, confirmed outside Offscreen. Each has its own history; none stands in for another. An active subscription proves a billing lifecycle, not an entitlement, and not remaining allowance. A refund is confirmed only by the external result. An account's usage allowance is shared across all of its stories; a story is where spend is attributed, never a separate allowance. Customer allowance, company provider spend and fictional resources have different histories. A screen may show them together. It must not treat them as one balance. Who pays for another participant is an open business rule. A one-payer, several-beneficiary layout is a stress test, not approval of a family plan.

#### Actions that stay conditional

| Proposed action       | Required shape                                                       | Still not granted                       |
| --------------------- | -------------------------------------------------------------------- | --------------------------------------- |
| Explain access        | Read effective capability and blockers; payer detail may be omitted  | —                                       |
| Goodwill allowance    | A new bounded record: beneficiary, expiry, reason, case, cap         | A rewrite of the purchase               |
| Provisional access    | A visible exceptional source with start and end                      | A mutated contract                      |
| Reconcile a mismatch  | Compare authoritative sources                                        | Inventing a payment success             |
| Change subscription   | An explicit commercial lifecycle operation                           | A local badge flip                      |
| Refund                | A separate money request plus a verified result, with a ceiling      | Support's allowance grant               |
| Bulk promotion        | Eligibility, funding ceiling, exclusions, preview, separate approval | A drafted campaign that is already live |
| Pause sponsored spend | Stop new admission; do not pretend in-flight charges vanished        | A kill switch over committed play       |
| Export                | Its own purpose and authority                                        | Inferred from per-account view          |

No direct ledger surgery. Staff cannot delete usage, rewrite a provider charge, or paint an invoice green. Unknown provider data is unknown, not zero revenue and not a successful refund. A paid plan does not erase a restriction. A platform spending stop can leave history readable while blocking new charged generation. A timed-out compensation must not double-grant on retry. A provider charge without a publication does not automatically bill the player. A catalog change that would touch existing contracts shows the affected versioned population and waits for a customer-policy decision.

Prices, SLA numbers, exact monetary thresholds and the ledger schema are not decided here.

**Normal.** Support sees valid payment evidence, a stale entitlement, and a separate platform stop. Revenue Operations reconciles or issues a narrowly bounded provisional remedy, then checks effective gameplay permission. If the provider is late, the case stays pending.

**Negative.** A goodwill allowance is not a refund, and a refund is not an allowance. Retrying a lost acknowledgement does not create a second grant. Fictional gold is not an editable commercial balance. An active subscription does not imply unlimited sponsored usage: entitlement, remaining allowance and the platform spending stop are checked separately.

### `admin/commercial-and-trust.md`: Trust and privacy are a different mandate

Trust & Safety investigates evidenced harm, policy abuse or security-relevant behavior and applies proportionate restrictions. Privacy handles verified requests for access, correction, portability, deletion or objection. The same person may do both jobs on different days. The jobs do not share an evidence audience. A Support agent does not inherit abuse-report inspection. A privacy operator does not inherit enforcement.

Private fiction is not misconduct. Tragic, violent or unusual story text is not, by itself, evidence against the player. Separate fictional content from harassment of another participant, unauthorized disclosure, fraud, and abuse of company-funded generation.

| Information class      | Boundary                                                              |
| ---------------------- | --------------------------------------------------------------------- |
| Ordinary metadata      | Need-to-know status, not the whole file                               |
| Protected account data | Its own sensitive read and purpose                                    |
| Private narrative      | Default private; a case-scoped reason to inspect                      |
| Raw model context      | Separate from trace metadata. See AI investigation                    |
| Trust evidence         | Specialist audience; a safe customer summary may omit the complainant |
| Commercial evidence    | Not a moderator entitlement                                           |
| Staff audit            | Governance review; the subject cannot clean their own log             |
| Data-rights package    | Restricted privacy operations; purpose-bound export                   |

A removed login is not erased data. A processor copy or a lawful audit record may remain, and the workflow must say so. Deletion must not drop another participant's shared history or falsify a ledger. Exact legal deadlines and retention windows are not set on this page. An illustrative retention number does not become product policy. Request verification, export audience, and deletion across stored classes stay unratified in [Player data lifecycle](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/designs/backlog/player-data-lifecycle/README.md#eight-unresolved-decisions).

**Normal.** A participant reports unwanted contact. Trust checks the real participant relationship, reads only permitted evidence, and applies a scoped restriction with an appeal. Support sees the safe customer-facing status, not the complainant file. An appeal is a new review. It does not let the original reviewer erase the record.

**Negative.** A villain's generated dialogue is not the player's harassment. A spend spike is not a fraud finding. "No data affected" is not a valid close when the read was not recorded. Deleting the login while a processor has not confirmed its copy is partial, not complete. Restricting one participant does not open another participant's private text or payer record. Account restriction, content restriction, campaign pause and commercial hold stay separate switches.

### `admin/gameplay-and-liveops.md`: (opening)

**Owns:** how staff understand which rules and Storyteller configurations affect which campaigns, and how a future change to behavior is rolled out without rewriting history.

**Does not own:** commercial refunds, provider billing implementation, or the engine's meaning of an accepted action.

**Status:** proposed product target, 2026-11-14. Owner review still required. This page is the proposal, not an accepted production kill-switch and not an implemented LiveOps console (illustrative examples).

A change to future behavior is released by named version to a chosen audience under an explicit adoption policy. Publishing a catalogue or approving a proposal changes no active world until adoption activates it, and emergency controls limit only future eligibility.

### `admin/gameplay-and-liveops.md`: The question

What behavior is currently active, for whom, why, and what is the safe path to change it?

A change may improve latency and cost while damaging continuity or a player-selected style. The operator must see the intended effect and its blast radius before activation. This is not an unrestricted console where any employee edits prompts, TypeScript, SQL or world state.

Narrative presentation, Storyteller profile content, task recipe and model routing, game rules, visibility, sponsorship pauses, experiments, and data migrations are different categories. A code deployment, a model-route change, a historical repair and an emergency spend pause are not the same operation. Admin may orchestrate or observe a release. It does not own arbitrary authoring.

### `admin/gameplay-and-liveops.md`: Adoption policies

Campaigns persist with earned time, committed consequences and source-linked memory. Each class of change picks an adoption policy on purpose:

| Policy                        | Promise                                                                           |
| ----------------------------- | --------------------------------------------------------------------------------- |
| New campaigns only            | Existing stories keep their declared behavior unless migrated                     |
| Compatible forward update     | Committed truth stays intact; future nonmechanical behavior may improve           |
| Opt-in upgrade                | Affected players knowingly accept a meaningful creative or rule change            |
| Controlled migration          | Current state and active tasks are handled explicitly and the outcome is verified |
| Emergency restriction or stop | Future eligibility can be suspended. Past history is not erased                   |

Default toward protecting established commitments. A profile update cannot silently turn a quiet campaign into mandatory heroic action. A model-route update cannot grant an expired entitlement. Higher pricing cannot grant permission to reroll dice or fabricate earned time.

Two facts do not move:

1. Already committed mechanical events remain historical fact. Rollout and rollback do not reroll accepted actions, erase receipts, or retroactively transfer inventory.
2. Already published passages were seen. A defined correction workflow may address them. A model rollback does not make readers un-see them.

A migration is not a story fork. A story repair is not a configuration rollback. The exact matrix of automatic, advised and mandatory changes remains an owner decision.

### `admin/gameplay-and-liveops.md`: Release lifecycle and emergency controls

Prepare a named version, classify compatibility, select an audience, review blast radius and fallback, authorize that specific target, activate only the allowed audience, observe cost, reliability and continuity, then pause, roll back or expand within authority. An approved proposal is not yet active. States such as draft, approved, scheduled, activating, active, paused, rolled back and partially applied must reflect verified conditions.

| Control                       | May                                                       | Must not claim                                             |
| ----------------------------- | --------------------------------------------------------- | ---------------------------------------------------------- |
| Stop new sponsored model work | Hold or reject new eligible sponsored dispatch            | Reverse spend already incurred                             |
| Pause a named route           | Prevent unsafe future work for that route, task or cohort | Cancel every in-flight task with certainty                 |
| Disable a defective feature   | Gate new use of a bounded capability                      | Undo prior published consequences                          |
| Halt rollout                  | Return compatible future operations to an earlier version | Rewrite old campaign history or rebind every captured task |
| Restrict a risky cohort       | Reduce abuse under a separate Trust or Commercial policy  | Confiscate paid rights without a defined process           |
| Controlled campaign recovery  | Resolve proven corruption in a named story                | A generic platform rollback                                |

A narrowly authorized responder should be able to stop **new** runaway funded dispatch without unrestricted financial, privacy or world-editing power. If billing telemetry is missing, exposure is **unknown**, not zero.

Shared campaigns must not receive two incompatible rule engines by random cohort assignment. Do not call a cohort successful because measured failures were excluded or because only returning users were counted.

### `admin/gameplay-and-liveops.md`: Worked negatives

- A prompt change is approved and never activated. Support does not report it as current.
- A mechanical variant would split two participants in one shared world. The rollout is prohibited or brought under one common policy.
- Read-only release access cannot operate a global stop through a deep link.
- An active task still uses a captured older version. The operator can see that instead of assuming the latest deployment rewrote it.
- A live model rollback does not permit a second charge or a redraw of an already accepted action.
- Stopping an experiment does not silently confiscate a previously awarded entitlement.
- An emergency stop does not repair a world, reverse spend, or authorize an export of player data. Repair is a separate controlled campaign recovery; export is its own purpose and authority (commercial and trust).

Support can explain a player's effective version. It does not activate production. Commercial owns funding economics. LiveOps may stop a dangerous exposure and does not rewrite financial transactions.

No rollout percentage, rollback mechanism, release tool or production kill-switch implementation is decided here.

### `admin/operator-workflows.md`: (opening)

**Owns:** the interaction contract for a staff action that crosses workspaces, from finding a subject to a verified effect.

**Status:** proposed journeys, 2026-11-14, pending owner acceptance. This page is not a route map and not permission to perform the writes in the examples; gated writes stay gated. Where a landed Admin slice already records a case or a read, that slice does not expand into these journeys.

A staff action is a lifecycle with an accountable actor, a bounded scope and a visible status. It ends in verified success, verified failure, or an honestly partial or unknown result. Clicked, approved, provider-accepted and job-queued are never completion.

### `admin/operator-workflows.md`: Surfaces

| Surface               | Must show                                                                             |
| --------------------- | ------------------------------------------------------------------------------------- |
| Global finder         | The right subject, access-filtered, with freshness, and no forbidden metadata         |
| Entity context        | Source, time, verified versus unknown, and only related records the operator may open |
| Case workspace        | Owner, subject, private versus customer-visible evidence, next action                 |
| Access explanation    | Effective capability, scope and reason, without leaking the hidden policy             |
| Action composer       | One bounded change: target, blast radius, cost, side effects, reason                  |
| Approval queue        | Requester, exact effect, approver, expiry. Revocation is visible                      |
| Action history        | Attempt, pending, unknown, partial, verified result, later compensation               |
| Delegated player view | Permanent actor and target, scope, duration. Non-mutation when the mode is view       |

No route names are selected.

### `admin/operator-workflows.md`: Lifecycle

**Draft → preflighted → awaiting approval when required → authorized → executing → awaiting verification → verified success, verified failure, or partial / unknown.**

Cancel, expiry, rejection and supersession happen before execution. Reversal and compensation are new attributable actions. They do not delete the earlier record.

Every step is accountable and scoped. The operator is the named actor, even when assisting as a player. Each action carries one target, its blast radius and the grant that allows it, and nothing mutates silently: a change the operator did not compose is not made on their behalf. The state the operator sees is the lifecycle state, so partial and uncertain results are shown as such rather than rounded to success or failure.

| State                | Means                                                      |
| -------------------- | ---------------------------------------------------------- |
| Denied               | No current grant can produce this effect                   |
| Can request          | Someone else may consider this exact proposal              |
| Waiting              | Not approved yet, or blocked on a dependency               |
| Authorized but stale | Input, state or approval changed. Preflight again          |
| Outcome unknown      | Inspect the original attempt before any retry              |
| Partially completed  | Name the verified parts and the remediation                |
| Completed            | The target's authoritative state shows the intended effect |
| Compensated          | A later action remedied impact. History remains            |

### `admin/operator-workflows.md`: Journeys

The journeys below are product sequences that illustrate the lifecycle, scoped action and status contract above. They are not implemented flows. Each powerful step still needs the grant named on authority, commercial and trust, or AI investigation.

**Normal — ordinary access complaint.** Support finds the account, reads effective entitlement and a separate restriction, and answers from the safe status. If the mismatch needs Revenue Operations, Support files the case with both sources linked. Nobody retries a grant because the first screen was slow.

**Normal — repeated failed narration.** Support sees player impact. Engineering sees the task timeline. A goodwill allowance, if the offering has such units and the cap allows, is a new allowance record. It is not a refund and not a reroll of the settled action. See AI investigation.

**Conditional — shared-campaign continuity.** Staff may inspect the shared committed state they are permitted to see. Repairing another participant's private material, or editing committed history, is not part of this journey. Shared-play rules remain a [deferred design](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/designs/backlog/shared-play/README.md).

**Conditional — model-cost incident.** One incident, a proposed stop of new paid dispatch, finance exposure, and customer remedy are separate actions. The stop does not cancel in-flight provider charges and does not unpublish past passages.

**Staff join and leave.** Overlapping responsibilities compose by union of intact grants. When access is revoked mid-investigation, saved views die and an in-flight approval does not execute on the departed employee's leftover session.

### `admin/operator-workflows.md`: Negative

- A deep link does not disclose a protected record or grant the power to open it.
- Assist as Player is attributed to the operator and cannot smuggle a staff-only write into the player session.
- Investigate in Sandbox does not mutate the live campaign.
- An unknown provider result is not completed, and it is not retried into a duplicate credit or a second state repair.
- Customer-visible notes do not contain raw prompts, complainant identity, or another participant's private text.
- Closing a case to satisfy a count, when the evidence is insufficient, is not a finding.
- Resolving or closing a support case does not prove that a refund or a repair happened. Only the target's authoritative state shows the intended effect (the Completed state above).
- Finding a player does not reveal a raw prompt. Lookup shows the access-filtered subject, freshness and safe status; raw model context needs its own grant on AI investigation.

### `admin/player-360-and-support.md`: (opening)

**Owns:** how a staff member investigates an account, a campaign and a case without treating payer, participant and character as the same person.

**Status:** proposed product target, 2026-11-14, except where a landed Admin slice is named below.

### `admin/player-360-and-support.md`: Target Player 360 and current support projections

**Target (Player 360).** One investigation view keeps staff identity, account, payer, beneficiary, campaign, membership and character distinct. It shows what each fact is (verified, pending, stale or unknowable) and offers only bounded, attributed interventions. It is a proposal, not a shipped screen.

**Current (narrow support projections).** Player-safe reads and case anchors exist from the Admin wave. The Situation UI in OBS06/07 is synthetic. Full Turn Capsule disclosure and production Support grants are **not** implemented (illustrative examples). These projections answer a few support questions; they are not Player 360 and do not imply it. Nothing below describes them unless it says so.

### `admin/player-360-and-support.md`: Subjects that must stay distinct

One account is not one story owner and not one payer. The console must not be designed around that shortcut.

| Subject                  | Is not automatically                            |
| ------------------------ | ----------------------------------------------- |
| Staff identity           | The player, even if the same human has both     |
| Player account           | The payer, the campaign owner, or the character |
| Campaign                 | One participant's private profile               |
| Membership               | Campaign ownership or billing authority         |
| Controlled character     | The human account                               |
| Commercial payer         | Every participant in a shared campaign          |
| Entitlement beneficiary  | Whoever paid                                    |
| Grant source             | Fictional currency or a provider invoice        |
| Published shared content | Another member's private notes                  |

Account, player, campaign membership and character are four separate subjects in the target view. These distinctions are conceptual, not a promise that shared campaigns, family plans or gifting exist in the first playable version. Do not invent campaign roles the gameplay product has not defined.

### `admin/player-360-and-support.md`: What the operator must be able to answer

Who is this account, and in which campaigns does it participate? Which character is associated? Who else is affected if this campaign is restricted or repaired? What can the person do **now**, and why? Who funded the relevant ability to play, if that is known? Which facts are shared, and which records are private to someone else? Which of those states are verified, pending, stale, or unknowable?

Effective access is four questions, not one Premium badge:

1. Is there a paid, sponsored or granted commercial relationship?
2. Is the specific gameplay capability entitled to this beneficiary?
3. Is there enough verified remaining allowance?
4. Is the account, campaign or platform operationally allowed to proceed, or held by a restriction, a failed sync, a budget stop or an incident?

Example: subscription active, entitlement sync pending, allowance positive, global provider spending paused. The summary must not become "Premium works."

#### Provenance, freshness and minimal projection

Every shown fact carries its source and freshness, and a view projects the minimum the operator's grant allows. Unknown is different from zero. A read-only Support view stays coherent on summary and operational metadata. A refused or blank forbidden panel does not imply that other private records do or do not exist. Deep links are references, not access tokens. A player lookup returns summary and operational metadata, not a raw prompt; raw model context is a separate Tier C grant on AI engineering and investigation.

### `admin/player-360-and-support.md`: Shared campaigns

Shared campaigns are a deferred design ([shared play](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/designs/backlog/shared-play/README.md)). This section keeps the vocabulary ready so Admin is not reinvented when multiplayer arrives; nothing here depends on it.

Open a campaign from a player profile and keep that participation context. Distinguish shared committed state from each member's character. Show whether an incident affects one participant, a character, or the shared world, and show blast radius before any intervention.

**Negative:** permission over Alice does not authorize Bob's account, payment instruments or private materials. Shared facts both can see are different from Bob's personal data. A grant aimed at one beneficiary cannot be reassigned by opening a case or by player-preview mode. A sandbox reproduction does not mutate live state. A story fork is not the same operation as undoing a bad event in an existing shared game.

The payer-versus-beneficiary-versus-participant journey is a design stress test. It is not an approved family plan or a settled multiplayer billing model.

### `admin/player-360-and-support.md`: Timeline and intervention

The timeline is typed events, not one list: participation, game operation, published story, commercial fact, support case, administrative intervention, trust or privacy state, and system incident. A request is not success, a queued intervention is not a completed repair, and proposed, approved and verified outcome stay distinct. Closing or resolving a case is a status of the case, not evidence of any effect. The interface does not claim evidence that was deleted or never captured.

Every contextual action names target, intent, scope, authority, impact and outcome. There is no one-click free-form database edit from the 360 page. A player-view mode is not an admin mutation mechanism.

**Negative:** do not claim production Support investigation works end to end while grant issuance for live workers is absent. A Support persona example does not grant raw provider prompt access or cross-tenant impersonation. An uncertain paid dispatch is not silently charged twice. "No event returned" does not mean the player has no history. Resolving a support case does not prove that a refund or repair occurred.
