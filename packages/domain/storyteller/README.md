# @offscreen/storyteller

Storyteller profiles: reusable creative instructions a story is written with, and the writing skills they pin. The package owns their tables, rules and transactions.

Contracts: [STO-D01 E2](../../../work/designs/open/storyteller/E2-CONSOLIDATED.md) (owner-ratified 2026-12-05 at bounded scope) for storage and skills; [E1 profile candidate](../../../work/designs/open/storyteller/E1-PROFILES-CANDIDATE.md) for the sharing, mutation and story-use rules E2 carries. Those documents own intent; this page describes the source. The source is built; that is not operational qualification or activation.

## What it holds

- **Profiles** are `custom` or `builtin`. A custom profile starts private to its creator.
- **Revisions** are immutable. Saving or restoring appends one; the head is the highest revision number. Saving identical content returns the head unchanged.
- **Members** are `OWNER`, `EDITOR` or `READER`. Owners manage members and archiving; the last owner cannot be removed or demoted. Who may do what is decided in [`sharing.ts`](src/sharing.ts).
- **Availability** is a reversible archive flag. Revisions, members and pins are kept.
- **Built-in profiles** are published from [`content/storyteller/`](../../../content/storyteller) by [`storyteller-publish`](../../../tools/storyteller-publish/README.md).
- **Skill versions** are immutable, content-addressed skill trees stored in PostgreSQL. A revision pins exact versions.
- **Selection** is an exact `{ profileId, revisionId }` pin. An owner of an active custom profile, or anyone for an active built-in, may select it; others copy it first. Later reads of a captured pin return that revision, never the head.

Profile mutations (create, copy, save, restore, members, archive) take a caller `requestKey` and write a receipt in the same transaction, so a retry returns the stored result. Built-in and skill publication are operator paths without one.

## Public entrypoints

| Export | Content |
| --- | --- |
| `@offscreen/storyteller` | Profile operations and reads, selection, built-in publication, skills |
| `@offscreen/storyteller/db` | Drizzle tables |
| `@offscreen/storyteller/schemas` | Browser-safe schemas |

[`src/index.ts`](src/index.ts) is the list of exported operations.

## Where to look

| Task | Source |
| --- | --- |
| Create a profile | [`profiles/create-profile.ts`](src/profiles/create-profile.ts) |
| Copy a profile | [`clone-profile.ts`](src/clone-profile.ts) (shares `createRoot` with creation) |
| Save or restore a revision | [`profiles/revisions.ts`](src/profiles/revisions.ts) |
| Add, change or remove members | [`profiles/members.ts`](src/profiles/members.ts) |
| Archive or restore | [`profiles/availability.ts`](src/profiles/availability.ts) |
| Lock, authorize and receipt order shared by mutations | [`profiles/mutation.ts`](src/profiles/mutation.ts) |
| Queries, list and detail reads | [`profiles/queries.ts`](src/profiles/queries.ts), [`profiles/reads.ts`](src/profiles/reads.ts) |
| Selection and captured-revision read | [`profile-use.ts`](src/profile-use.ts) |
| Built-ins and skills | [`builtins/`](src/builtins), [`skills/`](src/skills) |
| Tables | [`db/tables.ts`](src/db/tables.ts) |

## Build and test

```bash
pnpm turbo run build typecheck --filter=@offscreen/storyteller
pnpm --filter @offscreen/storyteller test
```

`pnpm --filter @offscreen/storyteller test:integration` needs `DB_TEST_ADMIN_URL`: a loopback URL for the `postgres` superuser of a disposable PostgreSQL. It creates and drops its own database and roles. Never point it at a shared instance.
