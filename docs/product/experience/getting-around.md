# Getting around

**Type:** experience specification. **Owns:** how a signed-in participant moves between the places of the product without typing an address. **Does not own:** what each place shows ([stories home](stories-home.md), [story creation](story-creation.md), [reading and choosing](reading-and-choosing.md), [journal and return](journal-and-return.md), [settings](settings.md), [membership](membership.md)), the landing page and signing in ([first contact](first-contact.md)), or operator surfaces ([operator accounts and spending](operator-accounts-and-spending.md)).

## Purpose

A participant should always know where they are and reach any main place in one step, so the product feels like one place to return to rather than a set of addresses ([vision](../foundations/vision.md)).

## Required behavior

- Every signed-in participant page shows the same header: the product name, which leads home; the main places, **Home**, **My stories** and **New story**; and **Account**.
- The header shows which of those places the current page belongs to: My stories for a story and everything inside it, Account for the account and its membership page.
- The account page leads to the membership page and holds signing out.
- A page inside a story (the journal, a past passage, the archive) leads back to the story in one step.
- The header works at 320 CSS pixels wide without hiding a place, and by keyboard and screen reader, where it can be passed over to reach the page's content ([accessibility](../policies/accessibility.md)).

## Invariants

- **Getting around is navigation.** Following any of these links never starts, continues or ends a story, and never spends anything ([stories home](stories-home.md#invariants)).
- **The operator area is not advertised.** Participant navigation never links to or names operator surfaces ([operator authority](../policies/operator-authority.md)).

## Not required

- A breadcrumb trail, a sidebar, search or notifications: every place is at most one step below a header place today.
