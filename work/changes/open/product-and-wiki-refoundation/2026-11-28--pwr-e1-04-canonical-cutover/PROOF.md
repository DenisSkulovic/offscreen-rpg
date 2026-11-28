# PWR-E1-04 | joint semantic and navigation proof

**Owner:** integration custodian executes cheap checks; acceptance lead and owner own independent semantic/editorial acceptance. All checks pending. Input: 01/02/03 archive receipts on `implementation/product-and-wiki-refoundation`, actual latest main, pre-promotion reference `ea1df9bac04bb3aa6b874ef3727e7478c753ccd2`, promotion SHA, full-checkout graph baseline. No runtime/provider/cluster qualification. Do not assume earlier architecture review is execution proof.

## Canonical source and migration

- Exactly seven primary owners replaced from joined new files, actual final hashes recorded. Eight owned stage files gone (seven drafts plus custody README); `git ls-files docs-next/` returns no tracked paths, `test ! -e docs-next` succeeds (do not recursively delete any foreign path). No other canonical deletions; no executable/source/config/schema/dependency edits. Compare actual changed paths to allowed semantic and link manifest plus lifecycle metadata. No canonical link to draft. Any new conflict with current main returns to planner before join. Record actual promoted/base/join SHA and preserve other branch changes.
- Read every old claim group in E1-RECONSTRUCTION against actual new pages; one new owner or explicit preserved/retired disposition for each material claim. Use exact heading map and actual migration receipt; no retained safety/consent/history/provenance guarantee becomes weaker. Protect historical receipt content. Verify every typed dependent edge and material changed link, not only totals. Record actual affected ledger before archive.

## Populated staging isolation (T01, before any cutover mutation)

On the clean pre-cutover commit containing all three joined draft sets and the custodian README, record `git rev-parse HEAD`, the eight exact `git ls-files docs-next/` paths, their blob hashes and physical inventory including hidden/ignored entries. Require precisely the seven corresponding draft paths and `docs-next/README.md`, no symlinks or foreign entries. Run `pnpm wiki:health --json`, `pnpm wiki:content-health --json` (ordinary/default traversal, not changed-file scope), and `python3 scripts/check_docs.py`; retain actual exits, stdout/stderr and SHA-bound wiki graph/issue JSON. For the maintained wiki graph, assert `repoSha` equals recorded HEAD and `dirty` is false; inspect every `nodes[].id`, `edges[].from/to` and typed `contractEdges[].from/to` for absence of `docs-next/` paths. Assert no draft finding in default content-health or Python link-check results; verify source traversal roots still exclude staging. An inherited nonzero status with valid outputs is not a failed isolation check by itself. A missing parser/report, unexpected path, discovered draft, or new affected error blocks deletion; do not delete staging to make the check pass. Keep the populated-tree proof in existing joint evidence and verify it at T04 alongside the post-cutover absence proof.

## Reader and negative matrix

Use all eleven [discriminating specimens](../../../../designs/open/product-and-wiki-refoundation/E1-RECONSTRUCTION.md#discriminating-acceptance-specimens), with answers and exact final canonical anchors. In particular: narrative-only no body/clock; D&D instant vs 1:1 two-day journey; clock-enabled typed offer still declares exact timing; no duplicate SQL/document writer; no implied standing life; atomic and idempotent trade; nonmetric/multiera vs exact independent historical fork; rumor/private possibility not fact; freeform entry without compulsory wizard; quiet interval/failed generation no fabricated work or charge; full D&D/standing autonomy not claimed delivered. Compare each against the reference dispositions. A single material false inference is a failure. Independent reader reads front door and vision continuously, evaluates coherence/original composition and navigates five fixed questions (intent, authority, history, pace, implemented evidence) from root; record actual path/heading, detours and failures against baseline where available. No artificial score or word quota.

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
