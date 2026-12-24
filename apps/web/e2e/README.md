# What the end-to-end tests prove

What a person must be able to do with the whole application running, and the case that proves it. The product pages own the behavior; the [end-to-end testing standard](../../../.agents/rules/end-to-end-testing.md) says how a case is written, and the [testing guide](../../../docs/guides/testing.md) how to run them. A new or renamed case changes its row here: a unit test compares this list with the cases.

A row belongs here when the behavior needs the browser, Web, API, Worker and database together. What one screen shows for every answer is proven by the screen's own spec.

## Participant

| A person can | Product page | Proven by |
| --- | --- | --- |
| Begin a story from one word, read it, continue it and find it again | [One-word story](../../../docs/product/scenarios/one-word-story.md) | `a one-word prompt begins a story that is read, continued and found again` |
| Begin from a ready-made prompt | [Story creation](../../../docs/product/experience/story-creation.md) | `a story preset fills the Story Prompt` |
| Choose who writes the story | [Story creation](../../../docs/product/experience/story-creation.md) | `a story is written by the chosen storyteller` |
| Try again when the opening failed | [Story creation](../../../docs/product/experience/story-creation.md) | `an opening that failed is written when tried again` |
| Lose the connection while starting, and still have one story | [Story creation](../../../docs/product/experience/story-creation.md) | `a start whose answer is lost begins one story` |
| Continue the story by an option | [Reading and choosing](../../../docs/product/experience/reading-and-choosing.md) | `a chosen option is answered with the next passage` |
| See a passage written meanwhile without reloading | [Reading and choosing](../../../docs/product/experience/reading-and-choosing.md) | `a passage published elsewhere appears without a reload` |
| Try again when a step failed, with the story unchanged | [Reading and choosing](../../../docs/product/experience/reading-and-choosing.md) | `a step that failed leaves the story as it was and is written when tried again` |
| Lose the connection while choosing, and still get one passage | [Reading and choosing](../../../docs/product/experience/reading-and-choosing.md) | `a choice whose answer is lost is answered with one passage` |
| Know when live updates are lost | [Reading and choosing](../../../docs/product/experience/reading-and-choosing.md) | `a lost live stream is stated until the browser has it back` |
| Have a passage illustrated | [Reading and choosing](../../../docs/product/experience/reading-and-choosing.md) | `a passage is illustrated on request` |
| Reread an earlier passage | [Journal and return](../../../docs/product/experience/journal-and-return.md) | `the Journal opens an earlier passage in its published text` |
| Read what the story wrote down | [Library](../../../docs/product/storyteller/library-and-workbench.md) | `the Archive opens a document the story wrote` |
| Keep a story private | [Privacy and data](../../../docs/product/policies/privacy-and-data.md) | `a story of someone else is not available` |
| Never spend beyond the allowance | [Charges and spending](../../../docs/product/policies/charges-and-spending.md) | `a used-up allowance begins no story` |
| Become a member | [Membership](../../../docs/product/experience/membership.md) | `a person subscribes, pays and comes back a member` |
| Leave the checkout and come back to the same one | [Membership](../../../docs/product/experience/membership.md) | `a checkout left unpaid is the one Subscribe opens again` |
| Cancel the membership and see when it ends | [Membership](../../../docs/product/experience/membership.md) | `a cancelled membership says when it ends` |
| Learn that a payment failed | [Membership](../../../docs/product/experience/membership.md) | `a failed payment asks the member for attention` |
| Sign out | [Getting around](../../../docs/product/experience/getting-around.md) | `signing out ends the session` |
| Be led to sign in when the session ended | [First contact](../../../docs/product/experience/first-contact.md) | `an ended session leads to sign-in` |
| Share a browser with someone else without mixing the two | [Privacy and data](../../../docs/product/policies/privacy-and-data.md) | `a tab of the account before cannot start a story, and shows none of its draft`, `a soft navigation under another session reloads the whole document` |
| Use every page at 320 px, at 200 % zoom and by keyboard | [Accessibility](../../../docs/product/policies/accessibility.md) | `${name} is usable at ${size}`, one case for each page and size |

## Operator

The local Admin journey, [`local-admin.e2e.mjs`](../../../infra/development/local-admin.e2e.mjs), finds a person in Control and sets their limit ([accounts and spending](../../../docs/product/experience/operator-accounts-and-spending.md)).

## Not proven yet

- Attaching a library collection to a new story, and reading it in the Archive.
- An operator freezing one account or the platform, and the participant being told that writing is paused.
- Coming back to an unfinished Story Prompt.
- Signing in through GitHub: a test cannot call the provider.
