# D04 E1 | assigned implementation proof matrix

All NOT RUN; design specimens 60/60 are non-runtime design evidence. [Selected qualification](../../../../packages/domain/campaign-authority/QUALIFICATION.md) is complete controlling gate; below assigns actual tests and observable discriminators. [Construction §6](CONSTRUCTION.md) fixes target guard, actual managed COMMIT ambiguity, process ownership, deadlines and receipt. Cases are named schedules; each variant runs with a distinct manifest/owner keys/budget, no reset or shared tenant. Use deterministic barriers and two actual managed clients; never derive outcome from sleeps. Source construction can join pending native acceptance. No native run without explicit separate permission.

## 1. P01 and source isolation (Change 17)

From root: `pnpm exec turbo run build --filter=@offscreen/campaign-authority... --filter=@offscreen/db-migrations...`; `pnpm --filter @offscreen/campaign-authority exec tsc -p tsconfig.fixture.json`; `pnpm --filter @offscreen/campaign-authority test`; `pnpm --filter @offscreen/db-migrations test`. Actual compiled package and typed fixture, independent golden bytes and full worst-case row predicates; exact no-change legacy registry/baseline. Test files commands/receipts/scene/codec/fixture-contract/isolation. Report exact commands and counts, source revision; no PG or mock-PG acceptance.

## 2. Admission group (Change 18, P02/P03)

| Case | Required actual schedule and durable discriminator |
| --- | --- |
| A01 | Fresh additive migration; inspect catalog exact 3 permanent tables, scoped keys/FKs/C/checks/indexes, fixture schema separate, old prefix unchanged. Attempt invalid null/foreign/duplicate FK/check shapes in rollback tx. |
| A02 | Two clients arrive BEFORE common owner lock; same absent key identical, both winner orders, one op and one charge, same receipt; different request/cross-kind same key conflict, owner B same key independent. |
| A03 | Authorized full-range opening reservation only, no campaign/stage/notice. Unknown manifest/kind and unauthorized owner no charge. |
| A04 | Actual reserve COMMIT-unknown both committed and rolled-back outcomes, fresh primary exact original owner/key read, no new IDs/driver or wake from replay. |
| A05 | Two opening drivers both orders, exact prepare receipt/refs retained across restart; injected prepare rollback vs actual unknown COMMIT both branches, no duplicate genesis; current epoch revoke/regrant denies. |
| A06 | Final admit rollback after each campaign/association/root/stage/active/notice write; original prep retained, no partial admission. |
| A07 | Admit actual COMMIT unknown both branches; primary observation after original locks, exact original capture/stage/notice count, no repeated effect. |
| A08 | Start reserve vs obstruction and bind vs obstruction/terminal each winner order; late bind exact evidence only, no run/version advance; replay before stale CAS. |
| A09 | Two different keys/choices at same head both winner orders; one decision, one stage/notice, one charge, unchanged loser. |
| A10 | Same-key cross-campaign/cross-kind conflict before freshness, exact prior receipt replay after head advance; foreign/missing concealed. |
| A11 | Stale base, wrong offered choice, unsupported profile, no choice/active slot, no grant or exhausted sequence/budget refusal before charge/effect. |
| A12 | Terminal rejected retains consumed slot; repeated old or different choice not new op; no reroll. |
| A13 | Current read-only owner sees passage but canChoose=false even with unchanged viewVersion; revoke read returns not-visible; exact private bytes absent. |
| A14 | Collection discovery includes preparing row then associated campaign same original key, no duplicate on cursor, no GET/receipt replay mutation or notice. |

## 3. Publication group (Change 19, P04/P05)

| Case | Required actual schedule and durable discriminator |
| --- | --- |
| B01 | Exact completed result/prepared, normal publish one tx installs selected member/root, scene, selector and receipt. Scene/offer UUIDs allocated once. |
| B02 | Each named write rollback (adoption/revisions/root/stage/scene/operation/head/permit consumption); reopen primary exact pre-state and saved subject retained, no visible partial canon. |
| B03 | Actual publication COMMIT ambiguity both committed and rolled-back; original result and receipt on primary; no duplicate root/scene/notice/new IDs. |
| B04 | Foreign shape-compatible tx and one-at-a-time crossed scope/start/run/invocation/request/dispatch/settlement/result/event/terminal/body/seal/prep/stage/fence/handle/plan/fact IDs: refuse before adoption. |
| B05 | Terminal fence before complete survives reopen; no saved result/new work; classified closure only. |
| B06 | Terminal fence after complete before publish; normal denied, exact saved-subject recovery only, consume original permit same tx; replay without new permit after exact origin/disclosure. |
| B07 | Mount revoked between complete and publication, original epoch mismatch/regrant; no root/head change; exact prior permitted receipt distinct from new work. |
| B08 | Recovery expiry during actual lock wait and after writes; final DB clock and monotonic fence roll back whole tx incl permit consume. |
| B09 | Three scenes with inspect-latch local map/eligible policy; exact admitted choice/fact and retained scene3 fact, earlier root/offer immutable. |
| B10 | Same positive mounted pointer/member/grant path, exact retained source binding. |
| B11 | Caretaker alternative and source-bound/reference-only no-new-fact; no invented substitution. |
| B12 | Cross owner/choice/root/slot/version/path/role/revision/attachment/epochs/plan/source individually before complete and adoption; no latest fallback. |
| B13 | Current read paused between snapshots, advance head then resume => stale unavailable; exact historical read after unrelated grant withdrawal, corrupt bytes/title mismatch unavailable. |
| B14 | Exact owner-scoped opening/history cursor and limit+1, same timestamp ties, invalid/foreign cursor, stable history; no GET mutation. |

## 4. Custody group (Change 20, P06/P07)

| Case | Required actual schedule and durable discriminator |
| --- | --- |
| C01 | Reserve exact Invocation, confirmed COMMIT yields one local capability; actual Dispatch/observation same tx, Settlement exact Dispatch; three retained records distinct. |
| C02 | Reservation COMMIT unknown committed/rolled-back, no local capability; reopen, no reissue/retry even exact replay. |
| C03 | Dispatch actual COMMIT unknown both branches; primary after original locks, 0 or 1 observation as actual outcome, no duplicate effect. |
| C04 | Inject effect write rollback before COMMIT; no Dispatch/observation, capability burned, no later execution. |
| C05 | Owner write revoke vs dispatch both winner orders, plus revoke/regrant ABA after reservation; deterministic actual lock wait; denial zero, successful earlier effect exactly one. |
| C06 | Same mount revoke and epoch/regrant orders; no grant substitution. |
| C07 | Classified uncertainty vs dispatch both orders; pending invocation forbids fabricated safe held; valid earlier dispatch only. |
| C08 | Terminal fence vs dispatch both orders; no post-fence dispatch; exact observed settlement or terminally fenced absent Dispatch closure only. |
| C09 | Actual expiry while waiting for owner lock and after effect writes; rollback, zero committed effect, burned token. |
| C10 | Crossed invocation/origin/request/Dispatch, forged event category, Settlement without Dispatch or close-undispatched with Dispatch refused; exact replay vs changed bytes after reopen. |
| C11 | Late authentic settlement/bind after revoke/fence E-only, no private disclosure, no fresh run/work, no unauthorized phase/rights/version change; terminal reconciled rejection only eligible evidence. |
| C12 | Held→uncertain same phase, differing same disposition conflict, latest exact mark before CAS; no resurrection or new complete after terminal, compare versions. |
| C13 | Actual parent registers original child, exact reserve and actual child exit/reap; crossed host/permitF/generation/purpose/subject/exit receipt deny. Alive child cannot retire. |
| C14 | Lost parent evidence and unresolved primary outcome stay held; unknown reservation committed and absent branches resolved on primary, never infer from PID/time. |
| C15 | Gen2 only after exact gen1 unconsumed retired; old receipt retained and cannot execute, max2; revocation blocks replacement. |
| C16 | Actual expiry during owner lock wait and after writes at final authorization; no consume/admission/publication. |
| C17 | Rollback burns local capability, durable permit remains reserved; no blind reuse. Actual final COMMIT unknown observe exact outcome; exact historical receipt no fresh permit. |
| C18 | Guard target identity/lease and role negatives, no fixture production registry/export/host/relay/provider; all owned child/pool/lease closure, retain exact DB/manifest/receipt; separate operator cleanup and shared environment unchanged. |

Each group runner executes every case and every named variant (no silent skip), 30s per schedule, group limit 20min. If the bound cannot fit actual required schedules, planner revises explicit group split; never reduce proof. Query actual counts of op/campaign/scene/root/member/stage/notice/events/custody, versions/epoch and exact digest pairs; for effect count the committed Dispatch/observation itself, not a model-only witness. Record lock/backend and actual classified errors, no payload/private data. Exact source SHA/build hash and applied migration journal. Distinct fresh DB per group; run `pnpm --filter @offscreen/campaign-authority exec node test/native/run.mjs --manifest <exact operator-protected manifest> --group admission`, separately publication and custody; no default target. Actual execution by owner/acceptance lead only after source readiness, explicit authorization and target guard. G01/G02/P08/P09 never credited by this suite.
