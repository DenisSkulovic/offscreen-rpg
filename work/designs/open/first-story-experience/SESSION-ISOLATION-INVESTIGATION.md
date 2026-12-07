# Session isolation and native cache lifecycle | investigation report

2026-12-07. Provider-free corrective investigation under the Human Ownership Renewal. **Evidence and a proposal, not a contract.** [E2-CANDIDATE](E2-CANDIDATE.md) is unchanged; no production source, commission, G06 activation, `main` join or acceptance follows from this page.

## Verdict

- **The incumbent does not provide two ratified guarantees.** After a session change and a soft navigation, the layout's `OwnerScope` is not re-keyed ([§6](E2-CANDIDATE.md#6-session-incarnation-h3-g06-cf-8), [§10](E2-CANDIDATE.md#10-proof-cases-all-not-run)). A known refusal does not stop a command continuation or a retained server payload ([§5.2](E2-CANDIDATE.md#52-mainstream-ui-integration)).
- **The preferred identity candidate fails "no reload loop"** under a persistent refusal: 105–108 document loads in 3 s. Work on it stopped there. All its other discriminators passed.
- **The ratified §6 wording (page-owned keyed provider) also fails** after a detected change: Back and prefetched payloads show the old account.
- **Refusal latch and native cache coordination pass.** `issued`, `applied` and `watermark` can be removed. The B/C correction is +62 / −65 production lines.
- No run produced an unauthorized admission or spend. The backend tag guard was not exercised or changed.

## Review identity

| Item | Value |
| --- | --- |
| Baseline | `origin/main` `c0cb526245618ad8d4ec00af9dca0a3abedb0af1` (equals the planner's) |
| Candidate | Specimen copies only, [candidate/](specimens/session-isolation/candidate/); exact diff in [minimal-correction.diff](specimens/session-isolation/candidate/minimal-correction.diff) |
| Runtimes | Node 24.19.0, Next 16.3.5, React 19.3.0, TanStack Query and query-core 5.107.1, Vitest 3.2.7, happy-dom, Playwright 1.65.2 with Chromium. No upgrade; `pnpm install --offline --frozen-lockfile` |
| Contracts read | FSX E2 (whole), AGENTS, CLAUDE, verification, Git lifecycle, review policy §1, web stack rules (relevant lines) |
| Incoming | `change/web-craft-02-frontend-craft` `7e3d7b5f2`: adds `networkMode: 'always'` to `useCommand`; the proposed diff conflicts in that hunk. `change/web-http-01-shared-transport`: **uncommitted** edits in `queries.ts`, `use-command.ts`, `use-launch.ts`. Both were read only. Implementation must follow them |

## Method and commands

Run from [specimens/session-isolation](specimens/session-isolation/README.md). Tests import the production hooks, screens, `OwnerScope` and `requireUser`. Assertions state the requirement, so a FAIL on the incumbent is the finding. Raw logs are in [evidence/session-isolation](evidence/session-isolation/).

| Run | Result | Log |
| --- | --- | --- |
| `next build && node drive.mjs` (A) | observations | [A](evidence/session-isolation/A-next-identity.log) |
| `vitest run tests/b` | 13 pass, 5 fail (all incumbent) | [B](evidence/session-isolation/B-continuation.log) |
| `vitest run tests/c1` | 35 pass, 1 fail (intended mutation witness) | [C1](evidence/session-isolation/C1-ordering.log) |
| `vitest run tests/c2` | 19 pass, 3 fail (all incumbent) | [C2/C3](evidence/session-isolation/C2-C3-refusal.log), [witnesses](evidence/session-isolation/C2-mutation-witnesses.log) |
| `vitest run tests/d` | 25 pass, 7 fail (storage defects) | [D](evidence/session-isolation/D-pointer-custody.log) |
| Existing suites over the candidate | authn 39/39, stories 27/27, story-play 35/37; `tsc` clean | [regression](evidence/session-isolation/regression-candidate-overlay.log) |

The two story-play failures are `story-ordering.test.ts`. It calls `queryFn` directly and writes the cache by hand, which skips Query's cancellation. Replace it with the native-path cases; do not keep the Gate for it.

## A. Next.js identity lifecycle (real browser)

The session cookie is changed without reloading, as another tab would. Same-tab sign-out already does a full document navigation.

| Discriminator | Incumbent (A0) | Page boundary + reload (A1) | Page-owned provider (A2) |
| --- | --- | --- | --- |
| Same session keeps one QueryClient across pages | PASS | PASS | **FAIL** (new client per page) |
| Same-user re-login replaces the client | **FAIL** | PASS | PASS |
| Account A→B replaces the client | **FAIL** | PASS | PASS |
| No private child renders under a mismatched provider | **FAIL** | PASS | PASS |
| Old data gone from the live cache | **FAIL** | PASS | PASS |
| Outbound requests carry only the new tag after the soft navigation | PASS | PASS | PASS |
| Back after the change was seen by a page | **FAIL** (old content) | PASS | **FAIL** (old content) |
| Prefetched page after the change was seen | **FAIL** | PASS | **FAIL** |
| A 409 from a read recovers to the new identity | PASS (`router.refresh`) | PASS (reload) | PASS |
| Persistent 409, page that reads on mount | no loop | **FAIL: 105–108 reloads / 3 s** | no loop |

**Observed versus undiscovered.** In all three variants, a prefetched page opened before any server contact shows the old account's content, with zero server renders. Nothing here gives instantaneous cross-tab revocation; the guarantee starts when a page render or a request detects the change.

**Why the loop.** A page mismatch cannot loop: layout and page of one document share one `/me` read. The loop comes only from reload-on-query-refusal when `/me` succeeds but a feature read keeps refusing (for example, SSR and gateway disagreeing). The incumbent's in-memory latch does not survive a reload.

**Incumbent concealment.** After a refusal, the passage stays on screen and the event stream stays open until the refresh replaces the tree.

## B. Session refusal and asynchronous continuation

| Case | Incumbent | Latch |
| --- | --- | --- |
| Refusal while the fresh quote is pending | **FAIL**: pointer written, PUT sent | PASS |
| Refusal immediately before dispatch | no gap exists | one check covers both: no microtask runs between pointer write and PUT |
| Refusal after dispatch, outcome unknown | **FAIL**: sends a further status GET | PASS: pointer kept |
| Late command receipt | PASS | PASS: pointer resolved, nothing cached |
| Late higher quote | **FAIL**: written into the cleared cache | PASS |
| Late launch receipt | **FAIL**: navigates | PASS: pointer resolved, no navigation |
| Ordinary success | PASS | PASS |

The latch is one `AbortSignal` that `OwnerScope` places in `defaultOptions.mutations.meta`. Query passes `meta` to every `mutationFn`, so no new context, hook or package edge is needed (`story-play-web` and `stories-web` do not depend on `authn-web`). Browser cancellation is never treated as reversing a sent command. A reload during an in-flight PUT was **NOT RUN**.

## C. Query ordering and resource refusal

**C1.** Observers and `fetchQuery` of one key share one request. `refetchQueries` and `invalidateQueries` over cached data abort the older read, and Query ignores its late success. A cancelled `queryFn` still runs its own side effects: without `signal.throwIfAborted()`, a late 404 wrote the refusal marker over a newer success. With that check, no `issued`/`applied` counter is needed. Observation, same in both: invalidation before the first data arrives reuses the pending read.

**C2/C3** (real Now, Journal and publication screens):

| Requirement | Incumbent | Candidate | Line it depends on (witnessed) |
| --- | --- | --- | --- |
| Root 404 beats pending journal and exact-publication reads | PASS | PASS | removal cancels them |
| Displayed history concealed; not restored on remount | **FAIL** | PASS | `removeQueries` without `type: 'inactive'` |
| Missing single publication leaves the story | PASS | PASS | |
| Fresh story read restores only the story | PASS | PASS | history removal |
| Older SSR payload after the 5-minute gc window | **FAIL**: passage shown | PASS | `gcTime: Infinity` on the story view |
| Descendant refusal beats a pending story read | PASS | PASS | `cancelQueries(story)` |
| Late quote after a known story refusal | **FAIL**: PUT sent, pointer left | PASS | marker check before dispatch |
| Dispatched command, unknown outcome | PASS | PASS | |
| Stream frame cannot restore; fresh read can | PASS | PASS | |

The marker is the story query's own `{kind: 'refused'}` data. Session refusal and story refusal stay separate; a story refusal never reloads the application.

Changed behavior: story views are retained for the session scope, and a refused Journal stays refused until Now reads the story again (today, until gc).

**C4 (source inspection only, not run).** Library archive: own keys, `gcTime: 0`, concealment from its own 404. Its contract sets disclosure cutoff at the server commit and asks for no cross-feature refusal. Minor: the `unavailable` list omits the publication-choices query. Workbench: separate developer tier and keys, `gcTime: 0`, `notFound()` on 404, consistent with its "cleared on designation change" rule. No coordination gap that requires the player marker.

## D. Recovery-pointer custody

| Case | Observed (incumbent) |
| --- | --- |
| Valid pointer; other user or story; late older receipt; same-user re-login; no tag at rest | PASS |
| Write failure | PASS: nothing sent |
| **Invalid JSON or `null`** | **FAIL**: controls look enabled, clicks silently do nothing, no Check status (command and launch) |
| Wrong shape, command | blocked; status GET for `operations/undefined`; `still_unknown` |
| Wrong shape, launch status screen | render throws |
| **Read failure with an existing record** | **FAIL**: record overwritten, PUT sent |
| Removal failure after a receipt | no resend, stays blocked; **launch status screen crashes** |
| **Click, leave Now, return, click again while the first quote is pending** | **FAIL**: two PUTs, first pointer overwritten. The latch candidate's pre-write re-check fixes it. The server's one-admission rule was not tested here |
| Command never admitted, story unchanged | `still_unknown` on every check; paid controls stay blocked in that tab |

Smallest correction (**NOT RUN**, not prototyped), in `use-command.ts` and `use-launch.ts`, no shared storage library:

1. Read returns absent, valid or unreadable. Validate shape with a schema instead of a cast.
2. Unreadable or unreadable-storage: keep the record, disable paid controls, say that an earlier request cannot be read and nothing was sent. Never delete it.
3. Wrap `removeItem`; failure leaves the record and never throws into render.
4. Keep the re-check immediately before the write.

## Mechanism disposition

| Mechanism | Disposition | Basis |
| --- | --- | --- |
| Persistent authenticated provider | **Keep** | Only variant besides A0 that reuses cache across pages (A) |
| Page/provider identity comparison | **Add** | Only variant that stops mismatched renders and keeps reuse |
| Automatic full reload | **Keep for page mismatch; not for read refusals as specified** | Mismatch path is loop-free; read path looped |
| Scope refusal signal | **Add** (replaces the `refused` boolean) | `clear()` and `cancelQueries()` do not stop a running `mutationFn` (B) |
| Native query cancellation | **Use** | C1, C2 |
| Native same-key ordering | **Use** | C1 |
| `issued`, `applied` | **Remove** | C1; `signal.throwIfAborted()` covers the side effect |
| `watermark` | **Remove** | C2: cancel and removal cover descendants |
| Story refusal marker (query data) | **Keep**, with `gcTime: Infinity` | Native facilities have no cross-key refusal; witnessed |
| Recovery-pointer validation | **Add** | D |

## Proposal for decision

| File | Edit | Lines (approx.) |
| --- | --- | --- |
| `story-play/src/queries.ts` | Remove the Gate; marker, removal, signal checks, `gcTime` | +27 / −49 (measured) |
| `story-play/src/use-command.ts` | Scope, marker and pointer re-check before dispatch | +15 / −4 (measured) |
| `stories/src/use-launch.ts` | Scope checks before status read and navigation | +15 / −8 (measured) |
| `authn/src/owner-scope.tsx` | Signal in `meta` | +5 / −4 (measured) |
| same | Fence that unmounts children; `PageIdentity` | about +40 |
| 10 authenticated pages | Wrap in `PageIdentity` | about +30 |
| two pointer hooks | D correction | about +35 / −10 |

Net production change is about **+90 lines**. Only the cache-ordering part shrinks.

Regression tests: replace `story-ordering.test.ts` with C1/C2 native-path cases; B cases in both feature packages; D cases; a real-browser soft-navigation case in `session-incarnation.spec.ts` (re-login, then Link, Back and a prefetched page), plus a check that every authenticated page uses the boundary. The existing full-stack Playwright suite was **NOT RUN**.

Preserved: backend tag guard, Better Auth authority, no automatic resend, pointer-before-PUT, no tag at rest, GET truth with stream hints, no new store or framework.

Convention candidates for `stack-web.md`: a `queryFn` calls `signal.throwIfAborted()` before side effects; query coordination is tested through QueryClient or observers; a keyed provider in a layout is not re-keyed by soft navigation.

## Decisions needed

1. **Loop-free response to a read or mutation refusal.** Recommendation (untested as a whole): fence and conceal, then show a **Reload** button; reload automatically only on a page mismatch. Alternative: one automatic reload, detected with the native navigation-timing type, then the button. This amends the commission's "full document reload".
2. **FSX §6 wording.** It describes the page-owned provider, which failed. Amend it to persistent provider plus page comparison through the design correction lifecycle. §5.2's "watermark" wording changes with it.
3. **A command PUT refused with 409 `web_owner_changed` leaves a pointer** that status checks cannot resolve. The guard runs before any effect and `web_owner_required` is already treated as pre-admission. Recommendation: treat the 409 on the command or launch PUT the same way. Transparent browser PUT retry was not examined.
4. **No bounded exit for a never-admitted command** (launches have `launch_not_admitted`). Needs a server contract or an accepted limitation.
5. **Discarding an unreadable recovery record.** Not proposed. Closing the tab remains the only exit unless the owner chooses otherwise.

## Coordination

For the First Story Experience and Wave VI owners (W6-09 web, W6-11 qualification) and the Cursor frontend Changes. No lane, register or worktree of theirs was edited.
