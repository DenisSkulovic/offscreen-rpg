# Operations documentation

**Owns:** what runbooks and contributor guides are, the boundary between them and every other document type, their required structure, their content standards, how they are kept executable, and the compliance audit. [Documentation](documentation.md) owns current-state editing and page structure. [Technical documentation](technical-documentation.md) owns requirement sets and component READMEs, including the operating section of an infrastructure unit's README. [Architecture documentation](architecture-documentation.md) owns the deployment view, which names the environments. [Decision rights](decision-rights.md#resource-authority-and-live-operations) owns who may authorize an operation.

Read this before you write, restructure or review a runbook or a guide, and before you audit `docs/runbooks/` or `docs/guides/` for compliance. An audit applies the rules below. The auditor's own idea of good operating documentation does not replace them. What these folders hold today is not evidence of what they should hold.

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

The two types below make up the complete set. A document that fits neither is misplaced content, or a proposal to change this rule, which the owner decides.

| Type        | Answers                                                       | Contains                                                                                                                                 | Must not contain                                                                                                                                   | Location                                   |
| ----------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| **Runbook** | Event X happened, or is due, in environment E: what do I do?  | One trigger in one environment: the sections listed under [runbook structure](#runbook-structure), with exact commands and their results | Requirements, design, history, standing, change IDs, configuration copies, steps for one unit that its README already holds, more than one trigger | `docs/runbooks/<environment>/<trigger>.md` |
| **Guide**   | How do I accomplish task T in my own checkout or workstation? | One contributor task, in the sections listed under [guide structure](#guide-structure)                                                   | Requirements, design, history, standing, operations on a shared or non-disposable environment                                                      | `docs/guides/<task>.md`                    |

The routers `docs/runbooks/README.md` and `docs/guides/README.md` only route, as described in [routers](#routers).

### Environments

The [deployment view](architecture-documentation.md#views) names each environment, and the environment's source lives under `infra/`. A runbook exists only for one of these:

- an environment that exists in the current source, or
- an environment that the [ROADMAP](../../ROADMAP.md) or an accepted epic plan is bringing up, with a named owner.

A runbook may not exist for a retired environment or a retired component. That includes "do not run this" pages and recovery notes for a deleted fixture: Git is the history. A personal development environment that each contributor owns and can rebuild gets guides, not runbooks.

### Runbook triggers

A runbook answers exactly one trigger. These are the trigger classes, with the folder name that each class uses:

| Class          | Trigger                                                                          | Example file                         |
| -------------- | -------------------------------------------------------------------------------- | ------------------------------------ |
| Routine        | A planned operation: deploy, roll back, migrate, scale, rotate a secret, upgrade | `test-cluster/deploy.md`             |
| Alert response | A specific alert fires                                                           | `release/alert-api-error-rate.md`    |
| Recovery       | Loss or corruption: restore from backup, rebuild a node, repair uncertain work   | `release/restore-database.md`        |
| Incident       | The incident process itself: declare, assign roles, communicate, close           | `incident-response.md` (one, shared) |

A "reference" or "notes" page that collects several triggers is a finding. Split it into one runbook per trigger, or move each part to its home.

## Runbook structure

Every runbook opens with one line that names its type, its environment and its trigger. Its sections then follow in this order:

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

Every guide opens with one line that names the task and its reader. Its sections then follow in this order: **Prerequisites**, **Steps** (exact commands with expected results), **Result** (how to know the task succeeded) and an optional **Troubleshooting** section (symptom, cause, fix). One guide, linked first from the router, is the starting point for a new contributor. It takes them from a fresh clone to a running local system.

## Content standards

These apply to both types.

- **Exact and executable.** Every command can be copied and run as written. Placeholders use the form `<name>` and are defined before first use. Every command names its target explicitly, such as the cluster context, namespace, database or environment file. A procedure never relies on a default target.
- **Entrypoints over prose scripts.** Where the repository has an entrypoint, such as a `pnpm` script or a CLI under `infra/` or `scripts/`, the procedure calls it. It does not re-implement the entrypoint as a sequence of shell commands. A sequence that people run repeatedly is toil: automate it into an entrypoint, and the procedure shrinks to call it.
- **Generation rule.** No configuration value, resource name list, chart content or command-flag reference is restated in a procedure. Link the source, or the command's `--help` ([generation rule](technical-documentation.md#three-layers-one-fact-each)).
- **One owner.** The steps for one infrastructure unit live in that unit's README, and runbooks link them. No two runbooks cover the same trigger in the same environment.
- **No secrets.** A procedure names where a secret comes from. It never shows the secret's value, and its commands never put a secret in argv, logs or shell history.
- **Safety belongs in the procedure.** Stop conditions, the point of no return and explicit targets make an operation safe. A requirement about what the system must never do belongs to its requirement set and is linked. It is not restated as a warning.
- **Rerun behavior.** Each step either can be safely run again or says what happens if it is run again.
- **Current state only.** A procedure contains no history, no retired commands, no change or epic IDs, and no "previous version" links. The only standing allowed is the runbook's Exercised line.

## Keeping it executable

- **Same change.** A change that renames, removes or alters an entrypoint, environment, resource or alert updates every procedure that uses it, in the same change.
- **Exercised by running.** A runbook is verified only by running it against its environment and recording the result. Reading it or rendering its commands does not count. When a run finds a wrong step, fix the runbook in the same issue that recorded the run.
- **Alert linkage.** Every alert rule that notifies an operator links its alert-response runbook from the rule definition. Every alert-response runbook names an alert rule that exists.
- **Retirement.** When an environment, unit or alert is retired, its runbooks are deleted in the same change. They do not become tombstones.

## Routers

- **`docs/runbooks/README.md`** states what a runbook is, in one paragraph, and links this rule. It then lists each environment, linked to the deployment view and its `infra/` source, and under each environment its runbooks by trigger.
- **`docs/guides/README.md`** states what a guide is, in one paragraph, and links this rule. It names the starting guide, then lists the guides by task.

A router holds no standing, warnings, history or procedure content.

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

An audit of operations documentation, or of one runbook or guide, checks every item below. Report each failure as a finding: the file, the heading, the item number, the offending text and its target home under this rule. Material content may never be deleted to pass the audit; it moves to its home. Content that this rule says to delete (item 3) is the exception.

1. **Typed and placed.** Every file in `docs/runbooks/` is a runbook at `<environment>/<trigger>.md` or the router. Every file in `docs/guides/` is a guide or the router. Each opens with its type line.
2. **Environment.** Every runbook's environment is named in the deployment view and exists in `infra/` source, or is being brought up under a ROADMAP item or epic plan with an owner.
3. **Single trigger, nothing retired.** Every runbook has exactly one trigger, in a listed class. A page about a retired environment, unit, fixture or command is a finding, and the fix is deletion.
4. **Structure.** Runbooks have the nine sections in order. Guides have their sections in order.
5. **Executable.** Every command names its target, defines its placeholders and states its expected result. Spot-check every entrypoint a procedure calls: the `pnpm` script exists in a `package.json`, and the file path exists.
6. **Type fit.** No content that the [boundary test](#boundary-test) sends elsewhere, and none of the content listed under [belongs elsewhere](#content-that-belongs-elsewhere).
7. **One owner.** No step for a single unit is repeated from that unit's README. No two runbooks cover the same trigger in the same environment.
8. **Exercised line.** Every runbook ends with exactly one Exercised line, either a link or `Not exercised`.
9. **Alert linkage.** Every operator-facing alert rule in the source links a runbook that exists. Every alert-response runbook names an alert rule that exists.
10. **Guide boundary.** No guide acts on a shared or non-disposable environment, or needs authorization beyond working in your own checkout.
11. **Routers.** Both READMEs match [routers](#routers), and every runbook and guide is reachable from its router.

**Search leads** for items 3, 5, 6 and 8. Dispose of each hit, either as a finding or with the reason it is legitimate. A hit is not a verdict by itself, and the absence of hits does not prove compliance:

```bash
rg -n -i '\b(retired|historical|former|previous version|legacy|do not run|not authorized|no .* is authorized)\b' docs/runbooks docs/guides
rg -n '\b(PASS|NOT RUN|FAIL|NOT TESTED)\b|receipt|ratified|accepted' docs/runbooks docs/guides
rg -n '\b[A-Z]{2,}-[A-Z0-9]+(-[0-9]+)?\b|\bINF[0-9]+\b' docs/runbooks docs/guides
rg -n '(work/|evidence/|research/|/blob/[0-9a-f]{40}/)' docs/runbooks docs/guides
rg -n -i '\b(must|shall|never|guarantee)\b' docs/runbooks docs/guides
rg --files-without-match '^\*\*Exercised:\*\*' docs/runbooks --glob '!README.md'
```

**Result.** A runbook or guide is compliant when it has no open finding. The operations documentation is compliant when every document is, every alert is linked, and both routers route only.
