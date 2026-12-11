# Operations documentation

**Owns:** what runbooks and contributor guides are for, the boundary between them and every other document type, what each runbook section holds, how procedures are kept executable, and how to audit them. What `docs/runbooks/` and `docs/guides/` must hold (placement, opening lines, sections, the Exercised line, commands, secrets and routers) is stated by the [documentation requirements](../../docs/REQUIREMENTS.md#required-behavior), statements DOC-47 to DOC-62. [Documentation](documentation.md) owns current-state editing and page structure. [Technical documentation](technical-documentation.md) owns requirement sets and component READMEs, including the operating section of an infrastructure unit's README. [Architecture documentation](architecture-documentation.md) owns the deployment view, which names the environments. [Decision rights](decision-rights.md#resource-authority-and-live-operations) owns who may authorize an operation.

Read this before you write, restructure or review a runbook or a guide, and before you audit `docs/runbooks/` or `docs/guides/` for compliance. An audit applies the requirements and the practice below. The auditor's own idea of good operating documentation does not replace them. What these folders hold today is not evidence of what they should hold.

## What operations documentation is

Operations documentation tells a person how to **carry out a task**. It is the how-to quadrant of Diátaxis, split by reader and risk, following SRE and ITIL practice:

- **A runbook** is a procedure for operating a named environment. A named event triggers it: an alert fires, a deployment or rollback is due, a backup must be restored, a secret must be rotated, or capacity runs short. Its reader is an operator who may be under time pressure. That operator acts on state that other people rely on, or on state that is not disposable.
- **A guide** is a procedure a contributor carries out in their own checkout or workstation, on resources they own and can throw away. Examples: preparing a machine, running and testing the system locally, and authoring content.

Neither type states what the system must do, explains how it is designed, or records what has happened. Each links the documents that do. A procedure is only as current as the commands in it, so it is maintained like source and checked by being run.

## Boundary test

For any piece of operating content, answer these questions in order. The first "yes" decides where the content belongs:

1. **Does it state what must hold** (a guarantee, an invariant, a limit, a rule about what the system or a unit must or must not do)? That is a requirement: system requirements or the unit's requirement set.
2. **Does it explain structure or a technology choice?** That belongs to the architecture description or a decision record.
3. **Does it record that something was run, passed, failed, was accepted or was retired?** That belongs to a verification record, an issue record or STATUS.
4. **Does it apply to one infrastructure unit only** (install it, configure it, smoke-test it)? Put it in the operating section of that unit's README.
5. **Does it act on an environment that others rely on, or on state that is not disposable, or does it need authorization beyond working in your own checkout?** Write a runbook.
6. **Otherwise** it is a guide.

A fault experiment, such as "what survives a Pod deletion", is verification. It belongs in the [capability catalog](../../infra/verification/CAPABILITIES.md) and its verification records, not in a procedure.

## Document types

Runbooks and guides are the complete set; their placement is [DOC-47 and DOC-56] and their opening line DOC-7(../../docs/REQUIREMENTS.md#required-behavior). A document that fits neither is misplaced content, or a proposal to change the documentation requirements, which the owner decides. A runbook answers "event X happened, or is due, in environment E: what do I do?"; a guide answers "how do I accomplish task T in my own checkout or workstation?".

### Environments

The [deployment view](architecture-documentation.md#views) names each environment, and the environment's source lives under `infra/`. Which environments may have runbooks is [DOC-48](../../docs/REQUIREMENTS.md#required-behavior). Git is the history of a retired one: no "do not run this" pages or recovery notes for a deleted fixture. A personal development environment that each contributor owns and can rebuild gets guides, not runbooks.

### Runbook triggers

A runbook answers exactly one trigger of one class ([DOC-49](../../docs/REQUIREMENTS.md#required-behavior)). The classes, with an example file for each:

| Class          | Trigger                                                                          | Example file                         |
| -------------- | -------------------------------------------------------------------------------- | ------------------------------------ |
| Routine        | A planned operation: deploy, roll back, migrate, scale, rotate a secret, upgrade | `test-cluster/deploy.md`             |
| Alert response | A specific alert fires                                                           | `release/alert-api-error-rate.md`    |
| Recovery       | Loss or corruption: restore from backup, rebuild a node, repair uncertain work   | `release/restore-database.md`        |
| Incident       | The incident process itself: declare, assign roles, communicate, close           | `incident-response.md` (one, shared) |

A "reference" or "notes" page that collects several triggers is a finding. Split it into one runbook per trigger, or move each part to its home.

## Runbook structure

The opening line, the section order and the Exercised line are [DOC-7, DOC-50 and DOC-51](../../docs/REQUIREMENTS.md#required-behavior). What each section holds:

1. **Trigger.** When to use this runbook: the alert name, the schedule or the request. Also say when not to use it, and which runbook to use instead.
2. **Authority.** Who may run it, and which authorization it needs, linked to [decision rights](decision-rights.md#resource-authority-and-live-operations). State this once. The runbook never grants authority itself, and repeated "this page authorizes nothing" disclaimers are noise.
3. **Impact.** What the runbook changes, what state is at risk, the expected duration, and any user-visible effect.
4. **Preconditions.** The checks that must pass before the first change, each one a command with its expected result. Also list the stop conditions: if any check fails or is ambiguous, stop and escalate.
5. **Steps.** Numbered steps. Each step gives the exact command, its expected result and how to verify that result. Mark the point of no return, if there is one.
6. **Verification.** How to confirm the system ended in the intended state, beyond each step's own check.
7. **Back out.** How to undo the runbook, step by step, up to the point of no return. After that point, say what to do instead.
8. **Escalation.** When to stop, who to tell, and what to record.
9. **Exercised.** The last line of the runbook, written as `**Exercised:** <link>`, where the link goes to the verification or issue record of the most recent run, or as `**Exercised:** Not exercised`. This is the only standing a runbook carries.

## Guide structure

The opening line and sections are [DOC-7 and DOC-57](../../docs/REQUIREMENTS.md#required-behavior). Troubleshooting lists symptom, cause and fix. The starting guide, linked first from the router, takes a new contributor from a fresh clone to a running local system ([DOC-59](../../docs/REQUIREMENTS.md#required-behavior)).

## Content standards

The obligations on every command, entrypoint, configuration copy and secret are [DOC-52, DOC-53 and DOC-60 to DOC-62](../../docs/REQUIREMENTS.md#required-behavior). The reasons behind them:

- **No default target.** A command that relies on the current context or environment acts on whatever the reader happens to have selected; naming the target makes the procedure safe to copy.
- **Entrypoints over prose scripts.** A sequence of shell commands that people run repeatedly is toil: automate it into a `pnpm` script or a CLI under `infra/` or `scripts/`, and the procedure shrinks to call it.
- **Safety belongs in the procedure.** Stop conditions, the point of no return and explicit targets make an operation safe. A requirement about what the system must never do belongs to its requirement set and is linked, not restated as a warning.
- **Current state only.** A procedure contains no history, no retired commands, no change or epic IDs and no "previous version" links ([DOC-65](../../docs/REQUIREMENTS.md#required-behavior)). The only standing allowed is the runbook's Exercised line.

## Keeping it executable

- **Same change.** A change that renames, removes or alters an entrypoint, environment, resource or alert updates every procedure that uses it, in the same change.
- **Exercised by running.** A runbook is verified only by running it against its environment and recording the result. Reading it or rendering its commands does not count. When a run finds a wrong step, fix the runbook in the same issue that recorded the run.
- **Alert linkage** ([DOC-54](../../docs/REQUIREMENTS.md#required-behavior)). Link the runbook from the alert rule definition itself, so the operator reaches it from the notification.
- **Retirement.** When an environment, unit or alert is retired, its runbooks are deleted in the same change. They do not become tombstones.

## Routers

The runbook router is [DOC-55](../../docs/REQUIREMENTS.md#required-behavior), the guide router DOC-59, and both route only (DOC-6).

## Content that belongs elsewhere

| Content found in a runbook or guide                                         | Its home                                                                                                    |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| A guarantee, invariant, limit or "must never" about system or unit behavior | [System requirements](technical-documentation.md#system-requirement-concerns) or the unit's requirement set |
| An explanation of structure, data flow or a technology choice               | The architecture description or a decision record                                                           |
| Installing, configuring or smoke-testing one infrastructure unit            | That unit's README, in its operating section                                                                |
| A fault experiment and what it showed                                       | The [capability catalog](../../infra/verification/CAPABILITIES.md) and verification records                 |
| PASS, NOT RUN, receipts, acceptance or qualification state                  | Verification records and STATUS; only the Exercised line stays                                              |
| "Retired", "historical", "do not run" and "previous version" content        | Nowhere: delete it; Git is the history                                                                      |
| Change, epic or issue IDs, and what an increment delivered                  | Issue records, the epic plan or ROADMAP                                                                     |
| An environment that is intended but has no roadmap item or owner            | A design proposal under `work/`                                                                             |
| Configuration values and command-flag references                            | The source file or the command's own help                                                                   |

## Compliance audit

An audit of operations documentation, or of one runbook or guide, checks statements DOC-7 to DOC-10 and DOC-47 to DOC-62 and the invariants DOC-63 to DOC-67 of the [documentation requirements](../../docs/REQUIREMENTS.md). Report each failure as a finding: the file, the heading, the statement ID, the offending text and its target home under this rule. `pnpm docs:check` proves the tested statements; the auditor checks those marked `(inspection)`, spot-checking every entrypoint a procedure calls. Material content may never be deleted to pass the audit; it moves to its home. Content about a retired environment, unit, fixture or command (DOC-48) is the exception: delete it.

**Search leads** for DOC-48, DOC-51, DOC-52 and DOC-65. Dispose of each hit, either as a finding or with the reason it is legitimate. A hit is not a verdict by itself, and the absence of hits does not prove compliance:

```bash
rg -n -i '\b(retired|historical|former|previous version|legacy|do not run|not authorized|no .* is authorized)\b' docs/runbooks docs/guides
rg -n '\b(PASS|NOT RUN|FAIL|NOT TESTED)\b|receipt|ratified|accepted' docs/runbooks docs/guides
rg -n '\b[A-Z]{2,}-[A-Z0-9]+(-[0-9]+)?\b|\bINF[0-9]+\b' docs/runbooks docs/guides
rg -n '(work/|evidence/|research/|/blob/[0-9a-f]{40}/)' docs/runbooks docs/guides
rg -n -i '\b(must|shall|never|guarantee)\b' docs/runbooks docs/guides
rg --files-without-match '^\*\*Exercised:\*\*' docs/runbooks --glob '!README.md'
```

**Result.** The operations documentation is compliant when it has no open finding.
