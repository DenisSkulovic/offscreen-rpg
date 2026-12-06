# FSX-D01 | E2 consolidated candidate — First Story Experience

**Standing:** central convergence 2026-12-06 (Claude Code), basis `main` `d55b89ac9`. Supersedes the open alternatives in [E1](E1-CANDIDATE.md); E1 remains the evidence and provenance record. Author candidate for independent review and owner ratification; not ratified, commissioned or run. Shared contracts live in [central convergence](../../committee/first-playable/CONVERGENCE.md).


> **R1 corrections (2026-12-06, after independent review):** Production funding-hold recovery uses `opening-start` (C6). Home follows the canonical rule (C7). Package split `web/{stories,story-play}` and `api/modules/{stories,story-play}` is restored (C14). Body limit 256 KiB (C12). Profiles contribute typed defaults; there are no application taste defaults (C8). See [CONVERGENCE §16](../../committee/first-playable/CONVERGENCE.md#16-r1--response-to-the-independent-review-2026-12-06); §16 controls where it differs below.
## Selected
- **Journey and screens:** E1 §2 as written (Home, New story, launch status, Now, Journal, Archive, Dev link), functional and verbose, world-neutral. Sign-in callback becomes `/home`.
- **Lifecycle:** one launch, separate initialization and opening missions, automatic advance, durable dev hold, explicit **Open first scene** ([§2](../../committee/first-playable/CONVERGENCE.md)). Funding hold and explicit *Review opening cost* per E1 §3.1.
- **Launch identity:** Stories receipt, claim-first composition, same-ID status recovery ([§1](../../committee/first-playable/CONVERGENCE.md)). One status GET after a lost acknowledgement, then **Check status**; never resubmission (E1 §6.1 unchanged).
- **HTTP:** [§11.2](../../committee/first-playable/CONVERGENCE.md); errors per E1 §5.2 with canonical precedence. Body bound **176 KiB** on launch/quote routes, derived in [§11.3](../../committee/first-playable/CONVERGENCE.md) (supersedes the illustrative 160 KiB).
- **Session incarnation (H3):** canonical HMAC owner tag from the native session id, 428/409 guard, QueryClient per tag ([§11.4](../../committee/first-playable/CONVERGENCE.md)).
- **Client state:** Server Components for initial reads; TanStack Query v5 (added to catalog) for live/paged views; no Redux/Zustand, no Next route handlers or server actions as a backend (E1 §6.3).
- **Creation form:** prompt (24,000 units), optional template, optional preselected profile, 0–4 references, prepared experiences, collapsed **Customize** showing the effective typed settings ([§9](../../committee/first-playable/CONVERGENCE.md)), quote with phase split, Begin; dev-only *Hold after initialization* and *Inspect* when allowlisted.
- **Spoilers:** none in the POC (CF-6 deferred, [§4](../../committee/first-playable/CONVERGENCE.md)).

## Pending owner decisions
OD-W6-2 (Home recency; recommend derived, no new state), OD-W6-8a (default invention preset).

## Physical footprint (proposed)
```text
apps/web/app/(authenticated)/{home,stories/new,stories/launches/[launchId],stories/[storyId]/{page,history,archive}}/page.tsx   NEW thin pages
apps/web/app/(authenticated)/layout.tsx                                     NEW requireUser + owner tag
packages/web/stories/                                                       NEW feature package (screens, query options, schemas)
packages/web/authn/src/components/sign-in-button.tsx                        MOD callbackURL /home
apps/api/src/modules/stories/                                               NEW Nest controllers (compose Stories / Story Play / Usage operations)
apps/api/src/bootstrap/configure-http.ts                                    MOD route-specific 176 KiB parser
packages/platform/authn/src/{session,schemas}.ts                            MOD ownerTag
pnpm-workspace.yaml                                                         MOD catalog: @tanstack/react-query
```
