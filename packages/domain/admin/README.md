# @offscreen/admin

Local-development administration: which staff member may see or change which account, and the audit of it. It is not a production permission system. [Requirements](#requirements) state what must hold; the rest of this page maps the source and its known limits.

## Requirements

Accepted scope: ADM-D01 E1/A, owner-ratified and accepted for local development on 2026-12-08 ([design](../../../work/designs/open/administration/E1-DRAFT.md) §§4–7, [archived Change](../../../work/changes/archive/2026-12/other/2026-12-08--adm-d01-a-local-control/CHANGE.md)). Product intent is on the [Admin product page](../../../docs/product/admin/README.md); browser obligations are in [Admin Web](../../web/admin/README.md#requirements).

### Purpose

Let an explicitly designated local operator find the accounts they were granted, read each one's minimized identity and Usage figures, and set the sponsored lifetime allowance of one lane-owned account policy, with every disclosure and change attempt audited. Consumers: the local Admin API host (Admin dev entry only) and, through `./schemas`, Admin Web.

### Required behavior

- **Designation.** An operator is designated only by this checkout's private local profile, written by the explicit local setup command for an already signed-up user. The ordinary sign-in session identifies the operator; the profile grants the actions. An operator may administer their own account only when the profile designates it, and the designation cannot widen its own scope. An expired designation refuses Control; renewal is an explicit repeat of local setup, never an implicit extension.
- **Four independent actions.** `control.enter` (no target), `account.summary.read`, `account.usage.read` and `account.allowance.set`, each granted for one exact target user. Holding one grants none of the others.
- **Entry.** `GET /api/admin/me` returns the environment and the caller's own currently valid actions, and no account facts. A caller without `control.enter` is refused (403).
- **Discovery.** The account list returns only users for whom the caller holds `account.summary.read`, looked up by that exact ID set; never a global listing, search or email lookup. A granted user who does not exist is omitted. The list and the summary read disclose only user ID, display name and creation time; never email, tokens, avatar or other identity data. A write-only grant checks the target's existence without disclosing its summary.
- **Concealment.** A target that is not granted and a target that does not exist give the same answer (404 `not_available`), and the audit row names no subject.
- **Lane-owned policy.** A player has one shared Usage account, but its monetary policy and expenditure belong to a lane: scripted and live lanes each have their own account and platform rules and their own accounting, and neither reads, consumes or falls back to the other's. Scripted expenditure neither requires nor consumes real monetary allowance. Both transports use the same Usage implementation ([Usage](../../commerce/usage/README.md#monetary-policy-belongs-to-the-lane); owner decision 2026-12-09).
- **Usage read.** `GET .../usage` returns Usage's owned account read for one lane, the live lane when one exists, otherwise the sole scripted lane: account and enablement, that lane's account and platform rules with exact settled, held and signed remaining amounts, its sponsored allowance and recorded expenditure, its administrative state, and its transport. Missing, ambiguous, unavailable and missing-policy states are reported as such and never turned into numbers. A failed, timed-out or untrustworthy read answers `unavailable`, never partial totals.
- **Allowance change.** `PUT .../usage/allowance/:commandId` sets an absolute lifetime cap in whole microdollars through Usage's own operation, with the expected policy revision, the exact Usage account ID and a required reason. It changes only the `sponsored-lifetime` rule of exactly the policy the operator observed; [Usage owns](../../commerce/usage/README.md#local-account-administration) the publication, its validity and its receipt.
- **Stable policy identity.** The intended policy, including its lane, is fixed from the read the operator acted on through the write, its replay and its receipt recovery. A change whose intended lane is no longer the one being administered is refused, never applied to another lane's policy. `(not built)`: the command carries no lane and the write selects the lane again; see [Limits](#limits).
- **Replay.** Resending the identical command (same command ID and body) by a currently authorized operator returns the original receipt (`sameCommand`) without a second effect, even after later revisions. The same ID with a different body, actor or target is a conflict (409 `allowance_command_conflict`) and discloses nothing about the other command. A stale expected revision is refused (409 `allowance_revision_mismatch`) and is never rebased.
- **Outcomes.** A definite refusal before any write (`invalid_request`, `allowance_revision_mismatch`, `allowance_command_conflict`, `allowance_unavailable`, or `unavailable` before Usage is called) means nothing was saved. Any failure once Usage may have written answers `outcome_unknown`, never "not saved".

### Invariants

- **Authority comes only from the trusted profile and the session.** Grants are exact tuples (actor, action, target, environment, purpose, expiry): no wildcards, no actor × target cross-products, no union of actions across designations. Player ownership, first sign-up, email, GitHub identity and any browser-supplied actor, grant or "authorized" flag confer nothing.
- **Grants are bound to one environment.** A malformed grant set or a grant for another checkout is rejected wholesale at startup. A grant stops working at the instant it expires.
- **Fresh checks before every release.** Before returning any disclosure, before calling Usage for a change, and before returning a change's receipt, the operator's own native session is re-resolved (same user and same owner tag) and every disclosed or used grant is rechecked. A changed, ended or unavailable session or a lapsed grant withholds the whole response; after a change it withholds the receipt, which then answers `outcome_unknown` (or the session's own 401 or 409).
- **Audit before effect.** One durable `admin.access_audit` row per disclosed subject and per authorized change attempt is acknowledged before the disclosure is returned or Usage is called. If the audit write fails or its outcome is unknown, nothing is disclosed and no change is attempted. A list that discloses nobody is recorded as one empty-list row.
- **Denial audit.** A Control member whose target is refused by Admin's own check (no exact grant, or no such user) gets one denial row without subject before the 404. A caller without `control.enter`, an unauthenticated caller and an invalid request get no row. A refusal by Usage's own database-time grant check after Admin's check passed currently records no denial row ([Limits](#limits)).
- **Audit content.** Rows record actor, environment, action, purpose, outcome, designation, permitted subject, correlation (the command ID for a change) and coverage. A denial records no subject. Rows never hold names, emails, amounts, reasons, session tags, credentials, query text or content. The ordinary login may only insert rows; it cannot read, change or delete them. Rows outlive the user they name.
- **Audit is not financial truth.** A `mutation-authorized` row records an authorized attempt, not a saved change. Whether the change took effect is recorded atomically by Usage in its own receipt; Admin keeps no second financial ledger.
- **Fail closed.** Unavailable identity, session, audit or Usage authority refuses (`unavailable` or `outcome_unknown`); it never falls back to a weaker check.
- **Financial scope.** An allowance change never enables an account; creates, resumes or changes a lane; changes platform rules or another lane's policy; removes or rewrites other rules; resolves a hold; forgives settled or held amounts; or grants funding. Lowering below settled and held amounts leaves those liabilities in place. Existing liabilities, historical lane attribution and command receipts survive every change.
- **Admitted-change cutoff (session).** A change is admitted when the session recheck before Usage succeeds. A logout or session change after that point does not cancel the admitted write; it only withholds the receipt.
- **Grant authority at database time (Usage).** Independently of the session cutoff, Usage checks the shell and allowance grants against the database clock when its transaction starts and again immediately before publication. A grant that has expired by then refuses the write (`not_available`), whatever the session's state.
- **Bounded work.** A fixed number of Admin requests run at once; excess requests are refused immediately, never queued. Shutdown stops new admission, waits for admitted requests, then closes the Admin pool. No Admin request polls, retries a change automatically or starts gameplay.
- **Sanitized failures.** Responses carry only the problem-details code. Logs name the failed step and an error code (a SQLSTATE or system code), never messages, SQL, bound values or account data.
- **Credential isolation.** The dedicated `game_admin_allowance` login is read only from the private profile and used only by the opted-in local Admin dev entry. The ordinary API entry, Worker, Web and release builds never load it, and startup refuses unless both logins have exactly their expected rights ([database exception](../../../docs/technical/platform/database-infrastructure.md#ratified-db-d01-native-runtime-target), [Usage limits](../../commerce/usage/README.md#local-account-administration)). This separates trusted local code paths only; it does not protect against the host owner or a compromised API process.

### Bounds

Selected policy values stay until changed with evidence through this package. The dedicated pool size is an owner-ratified exception.

| Requirement served | Value | Kind |
| --- | --- | --- |
| A bounded, reviewable grant set | at most 200 grant entries; no duplicate designation/action/target or actor/action/target/environment | policy |
| Admin work cannot crowd out the API | at most 4 admitted Admin requests at once; the next is refused 503 at once | policy |
| The dedicated credential uses few connections | Admin pool at most 2 connections; connect/acquire 2 s; statement and idle-in-transaction 5 s | limit (owner-ratified DB exception); timeouts policy |
| Each Usage transaction is bounded | 5 s transaction timeout; 1 s finance-lock wait before it | [Usage-owned](../../commerce/usage/README.md#local-account-administration) |
| The private profile is small and exact | at most 64 KiB; exactly five literal `KEY=value` keys; regular non-link file owned by the user, mode 0600 | policy |
| Grants expire | denied at and after the expiry instant; local setup issues 7 days | limit (equality); policy (7 days) |
| Inputs are bounded | user ID 1–256 UTF-8 bytes, no control characters; lowercase canonical UUIDs; environment `offscreen-` plus 16 hex; reason 1–1024 bytes, not blank, no control characters; display name at most 4096 bytes, refused rather than truncated; at most 20 rules per scope | policy |
| Money is exact | integer microdollar decimal text, never floating point; caps and revisions 0 to 2^63−1; no `-0` | limit (financial representation) |
| Aggregates are exact even beyond bigint | settled, held and remaining totals may exceed 2^63−1 and are never clamped; on the wire each is at most 100 characters, and a larger value fails the read as `unavailable` | requirement: exact or unavailable; 100 characters: policy |

Financial bounds of the rules themselves (rule count per policy, revision overflow, cap domain) are [Usage-owned](../../commerce/usage/README.md) and are not Admin policy.

> **Needs clarification.** No latency or capacity objective exists for Admin reads. Measured read time grows with platform history and reaches the 5 s limit between 300,000 and 500,000 operations ([Usage measurements](../../commerce/usage/README.md#local-account-administration)). The owner decides whether a local objective is needed.

### Best effort

- Unexpected failures are logged by step and code. A logging failure never changes an answer.

### Not required

- A general-purpose lane management interface: creating, configuring, resuming or choosing lanes is not an Admin capability.
- Production staff access, staff identity, step-up authentication, live grant revocation, grant issuance UI, audit retention, audit viewing or export. These remain future intent ([staff step-up](../../../docs/technical/platform/identities-and-access.md#intended-capabilities-without-current-source), [authority and governance](../../../docs/product/admin/authority-and-governance.md)); the accepted local grants are not a production model.
- Grant changes without restart: grants are fixed when the process starts.
- Arbitrary SQL, general IAM, impersonation, refunds, payments, policy editing beyond the sponsored lifetime cap, story or membership reads or changes, raw prompts, provider activation, payer enablement, lane resumption and automatic gameplay. B1 (story membership read) and B2/C (attempt and publication investigation) remain planned intent under the [Administration design](../../../work/designs/open/administration/README.md), not commissioned.
- Lane policy, accounting and every financial rule and liability: [Usage](../../commerce/usage/README.md#monetary-policy-belongs-to-the-lane).
- Native session semantics: [identities and access](../../../docs/technical/platform/identities-and-access.md#authentication-and-sessions).

## Source map

| Entry | Contents |
| --- | --- |
| `@offscreen/admin` | `createAdminOperations`, `createAccountAdministration` (from Usage), the profile readers, the two database login checks, `errorCode` |
| `@offscreen/admin/schemas` | Browser-safe request, response and grant shapes |
| `@offscreen/admin/db` | The `admin.access_audit` table |

| File | What it does |
| --- | --- |
| `src/access.ts` | Grant checks, session recheck, refusal codes |
| `src/accounts.ts` | Account list, account summary, Usage read |
| `src/operations.ts` | Allowance change, request limit (four at once) and shutdown |
| `src/audit.ts` | Audit insert |
| `src/local-profile.ts` | The private `.env.admin` file and its four grants |
| `src/allowance-login-check.ts` | Compares the allowance login's real rights with the grant file |
| `src/runtime-login-check.ts` | Refuses an ordinary API login that is not `game_runtime`, can read or change the audit, can write financial policy or receipts, or belongs to another role |
| `src/failures.ts` | Names the step and error code of an unexpected failure |

Host: `apps/api/src/admin-dev-main.ts`, `apps/api/src/bootstrap/local-admin.ts` and `apps/api/src/modules/admin/`. Setup and use: [local Admin access](../../../docs/runbooks/development.md#local-admin-access). Local setup and API startup both run the two login checks.

## Limits

- A lost response or an ended session can hide the receipt of a change that was saved (`outcome_unknown`). Read the account again; nothing is undone or retried automatically.
- A logout that happens while Usage is already writing does not cancel that write.
- Grants are fixed when the process starts. Removing or renewing one needs a restart.
- **High (Admin and Usage), source-derived, not native-reproduced:** the allowance change does not bind the intended lane. `setAccountAllowance()` in `packages/commerce/usage/src/account-administration.ts` receives the account ID and expected revision but calls `pickAdministrativeLane()` again for a new publication. Counterexample: the operator reads the scripted policy at revision 1; a live lane is then provisioned with its own account policy at revision 1; the operator submits the original command, and it is published to the live allowance. This breaks [stable policy identity](#required-behavior). The ambiguous-lane read below belongs to the same later correction. Not fixed by documentation.
- **Medium:** with an ambiguous lane set (for example two live lanes), Usage's read returns the account with both policies `missing`, the allowance `missing` and lifetime totals of zero (`readUsageSnapshot` in `packages/commerce/usage/src/account-administration.ts`), and Control shows "$0.00" settled and held and "no policy exists". This breaks the read requirement: unavailable figures must not appear as zero or as absent policy. With no lane at all the zero is true, because every operation belongs to a lane. Usage's unit test asserts transport and lane state for the no-lane case but not the totals; no test covers the ambiguous case. A write in this state is refused (`allowance_unavailable`), so no wrong change follows.
- **Low:** a change in flight at shutdown is saved but answered `outcome_unknown`, because the shared auth drain refuses the final session check. Resending the same command returns the receipt.
- **Low:** a timeout between two statements is logged with code `unknown`.
- **Low:** a target refused by Usage's own database-time grant check after Admin's check passed answers 404 without a denial audit row.
- Account reads slow down as platform history grows; see [Usage](../../commerce/usage/README.md#local-account-administration).
- Only unit or source tests cover an unacknowledged audit insert, cleanup after a failed startup, symlinked or malformed profile files and two payer accounts in the browser.
- Unexpected failures answer `unavailable` or `outcome_unknown`. The API log names the step (`session-check`, `account-lookup`, `audit`, `usage-read`, `allowance-write` or the operation) and an error code such as a SQLSTATE, never the message, SQL or values.

```bash
pnpm --filter @offscreen/admin... build
pnpm --filter @offscreen/admin test
```
