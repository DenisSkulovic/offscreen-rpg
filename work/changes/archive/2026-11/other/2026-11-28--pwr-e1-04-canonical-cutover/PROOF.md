# PWR-E1-04 | joint semantic and navigation proof

**Owner:** integration custodian executes cheap checks; acceptance lead and owner own semantic/editorial acceptance. Cheap checks below were run by the custodian. [Reader and semantic acceptance](../../../../open/product-and-wiki-refoundation/2026-11-28--pwr-e1-04-canonical-cutover/EDITORIAL-ACCEPTANCE.md) records PASS for source-level reader specimens at `94a267c74b6f6ce7c276d7c1f2420eaeca7b112a` and owner approval of the editorial foundation. The earlier NOT RUN statements below describe the custodian checkpoint; full joint integration closure still requires the exact local ledger and close guard.

## Execution record (custodian, 2026-11-28)

Pre-cutover SHA `7c742615dc0bd2aaa3c4ba6dc90958377afcfe6f` on `change/pwr-e1-04-canonical-cutover`, parent of the cutover commit. Design tip before the change branch was that same SHA. Remote `implementation/product-and-wiki-refoundation` `92ade38d5fe395a6cecbe98d8b18340e8e1fcd57` is an ancestor. Main `b48af7e64ed8d9c818386db034c4b6cafabd244e` contributed only readiness review 02, copied here as blob `87c07730de98ccb950ea49c741b7ed93d3ae0e93`. Archived construction packets for 01, 02 and 03 stayed archived.

Custody README blob `5ac4599bc2e71b6c8c95e65b008be77b14f5e6a5`. Joined draft blobs matched that SHA: product README `79f18365c5ce2912cb6d30acc8fec53be6c62b1c`, vision `64a6c41425583adb5fdf69915d65f362d0baa6ac`, concepts `b5a8e509d28582c62bc9d3dd3816be9fdaa2ba0e`, rules `bd8b634c9021f2748e6487a2d462faecf341f036`, continuity `ac99dcf8c81a64c6ba2c9e08e490052d0da64827`, time `95e59528b564591c0e31dd80d1ed1f27dab9f5d8`, behavior `31fbf1fc25e6862a73a2ff70c60c461e849b691e`. Physical inventory was those eight ordinary files and their ancestor directories. No symlink, hidden, ignored or foreign entry.

Populated-tree isolation at that clean SHA, before deletion: `pnpm wiki:health --json` exit 1, `repoSha` equal to HEAD, `dirty` false, zero `docs-next/` node ids or edge endpoints. `pnpm wiki:content-health --json` exit 0 and `python3 scripts/check_docs.py` exit 1 contained no `docs-next` finding. Inherited nonzero wiki and Python exits are the baseline debt.

Canonical product drift versus main is the already joined promotion `15b5bab50` only. No later unique claim appeared on the seven owners. Database Foundation commits `bdf8b34f1`, `a5b1ccabb`, `72ee8c153`, `6a24754af` and `92ade38d5` remain on the design branch under `work/designs/open/database-foundation/`. They are not this cutover. No separate database implementation branch exists.

Post-cutover, before this record's commit, issue identities matched the populated-tree baseline when compared as code, path, target and message, ignoring line number: wiki 69, Python 115, content-health 20, with no added or removed identity. `git diff --check` against the pre-cutover SHA passed after two markdown hard breaks in `time-and-autonomy.md` were turned into separate paragraphs. `pnpm wiki:change-guard --mode plan` exit 0. `pnpm wiki:content-health --changed 7c742615dc0bd2aaa3c4ba6dc90958377afcfe6f` exit 0. Close mode is not run until the reconciliation required for archive exists. Human reading of the front door and vision, and the eleven specimen answers, are NOT RUN.

Five draft blobs are unchanged at the canonical path. Product README and time-and-autonomy differ for the M01 sentence and the paragraph breaks. Editorial specimens are PASS in EDITORIAL-ACCEPTANCE.md. This record does not authorize a main merge. Input: 01/02/03 archive receipts on `implementation/product-and-wiki-refoundation`, actual latest main, pre-promotion reference `ea1df9bac04bb3aa6b874ef3727e7478c753ccd2`, promotion SHA, full-checkout graph baseline. No runtime/provider/cluster qualification. Do not assume earlier architecture review is execution proof.

## Canonical source and migration

- Exactly seven primary owners replaced from joined new files, actual final hashes recorded. Eight owned stage files gone (seven drafts plus custody README); `git ls-files docs-next/` returns no tracked paths, `test ! -e docs-next` succeeds (do not recursively delete any foreign path). No other canonical deletions; no executable/source/config/schema/dependency edits. Compare actual changed paths to allowed semantic and link manifest plus lifecycle metadata. No canonical link to draft. Any new conflict with current main returns to planner before join. Record actual promoted/base/join SHA and preserve other branch changes.
- Read every old claim group in E1-RECONSTRUCTION against actual new pages; one new owner or explicit preserved/retired disposition for each material claim. Use exact heading map and actual migration receipt; no retained safety/consent/history/provenance guarantee becomes weaker. Protect historical receipt content. Verify every typed dependent edge and material changed link, not only totals. Record actual affected ledger before archive.

## Populated staging isolation (T01, before any cutover mutation)

On the clean pre-cutover commit containing all three joined draft sets and the custodian README, record `git rev-parse HEAD`, the eight exact `git ls-files docs-next/` paths, their blob hashes and physical inventory including hidden/ignored entries. Require precisely the seven corresponding draft paths and `docs-next/README.md`, no symlinks or foreign entries. Run `pnpm wiki:health --json`, `pnpm wiki:content-health --json` (ordinary/default traversal, not changed-file scope), and `python3 scripts/check_docs.py`; retain actual exits, stdout/stderr and SHA-bound wiki graph/issue JSON. For the maintained wiki graph, assert `repoSha` equals recorded HEAD and `dirty` is false; inspect every `nodes[].id`, `edges[].from/to` and typed `contractEdges[].from/to` for absence of `docs-next/` paths. Assert no draft finding in default content-health or Python link-check results; verify source traversal roots still exclude staging. An inherited nonzero status with valid outputs is not a failed isolation check by itself. A missing parser/report, unexpected path, discovered draft, or new affected error blocks deletion; do not delete staging to make the check pass. Keep the populated-tree proof in existing joint evidence and verify it at T04 alongside the post-cutover absence proof.

## Reader and negative matrix

Use all eleven [discriminating specimens](../../../../../designs/open/product-and-wiki-refoundation/E1-RECONSTRUCTION.md#discriminating-acceptance-specimens), with answers and exact final canonical anchors. In particular: narrative-only no body/clock; D&D instant vs 1:1 two-day journey; clock-enabled typed offer still declares exact timing; no duplicate SQL/document writer; no implied standing life; atomic and idempotent trade; nonmetric/multiera vs exact independent historical fork; rumor/private possibility not fact; freeform entry without compulsory wizard; quiet interval/failed generation no fabricated work or charge; full D&D/standing autonomy not claimed delivered. Compare each against the reference dispositions. A single material false inference is a failure. Independent reader reads front door and vision continuously, evaluates coherence/original composition and navigates five fixed questions (intent, authority, history, pace, implemented evidence) from root; record actual path/heading, detours and failures against baseline where available. No artificial score or word quota.

## Executable documentation checks (repo root, full checkout)

Run after T03 and again against exact final cutover candidate where applicable, with installed repo dependencies, no network or runtime stack:

```bash
python scripts/check_docs.py
pnpm wiki:health --json
pnpm wiki:content-health --json
pnpm wiki:content-health --changed <actual-pre-cutover-base-sha>
pnpm wiki:change-guard --mode plan --change work/changes/open/product-and-wiki-refoundation/2026-11-28--pwr-e1-04-canonical-cutover
pnpm wiki:change-guard --mode close --change work/changes/open/product-and-wiki-refoundation/2026-11-28--pwr-e1-04-canonical-cutover --base <actual-pre-cutover-base-sha>
git diff --check <actual-pre-cutover-base-sha> HEAD
```

Replace placeholders with recorded actual baseline (Design branch at start of 04; for plan/close use current open packet before archive; close requires completed actual reconciliation ledger and receipt). Record raw exit status separately from scoped acceptance: inherited wiki-health or Python-check nonzero exits are permitted only when actual findings remain inherited and outside E1; compare normalized issue identities and occurrence multiplicity, not totals. Review content-health findings, not only exit status. Compare existing baseline issues explicitly; no new broken path/anchor, authority route, unreachable canonical page or changed typed edge loss. Inspect graph JSON from `pnpm wiki:health --json` output directory for every affected incoming relation; no canonical discovery node from `docs-next/`. `NOT RUN` exit 3 for unavailable parser is not PASS; missing required checks blocks final acceptance, not architecture. Do not mutate tool to make a check pass. Confirm actual source/prose quality independently; link health cannot prove semantics.

## Stop and evidence

No acceptance until full matrix and required checks pass at exact candidate. Record nonblocking Medium/Low with durable owner and trigger, not invented proof. If failure scoped to prose/route, repair exact task before close; if authority or new current-source claim conflict, return to planner. No main join until all Changes archived on Design branch and owner/acceptance lead ratifies actual candidate. No runtime experiments or provider calls required or authorized.
