# What the end-to-end tests prove

What a person must be able to do with the whole application running, and the case that proves it. The product pages own the behavior; the [end-to-end testing standard](../../../.agents/rules/end-to-end-testing.md) says how a case is written, and the [testing guide](../../../docs/guides/testing.md) how to run them. A new or renamed case changes its row here: a unit test compares this list with the cases.

A row belongs here when the behavior needs the browser, Web, API, Worker and database together. What one screen shows for every answer is proven by the screen's own spec.

## Participant

| A person can | Product page | Proven by |
| --- | --- | --- |
| Begin a story from one word, read it, continue it and find it again | [One-word story](../../../docs/product/scenarios/one-word-story.md) | `a one-word prompt begins a story that is read, continued and found again` |
| Begin from a ready-made prompt | [Story creation](../../../docs/product/experience/story-creation.md) | `a story begins from a ready-made prompt` |
| Read a starter's prepared setup, choose it, and begin at no cost | [Story creation](../../../docs/product/experience/story-creation.md) | `a story begins from a prepared setup, read first and at no cost` |
| Read the titles of all starters whole | [Story creation](../../../docs/product/experience/story-creation.md) | `the titles of the starters are read whole beside what is said of them` |
| Change the Story Prompt after choosing a starter, and be asked about its setup | [Story creation](../../../docs/product/experience/story-creation.md) | `a prompt changed after choosing a starter keeps its setup, and the story asks what to do` |
| Choose who writes the story | [Story creation](../../../docs/product/experience/story-creation.md) | `a story begins with the chosen storyteller` |
| Keep a setup after changing the Story Prompt, or undo the change, and have the first passage written | [Story creation](../../../docs/product/experience/story-creation.md) | `a setup is read and kept after its Story Prompt changed, and the first passage is written` |
| Have another setup written for a changed Story Prompt, and try it again when it failed | [Story creation](../../../docs/product/experience/story-creation.md) | `a new setup for a changed Story Prompt takes the place of the one before` |
| Try again when the setup failed | [Story creation](../../../docs/product/experience/story-creation.md) | `a setup that failed is written when tried again` |
| Try again when the first passage failed | [Story creation](../../../docs/product/experience/story-creation.md) | `a first passage that failed is written when tried again, after the one setup` |
| Lose the connection while starting, and still have one story | [Story creation](../../../docs/product/experience/story-creation.md) | `a start whose answer is lost begins one story` |
| Leave an unfinished Story Prompt, and be asked first | [Story creation](../../../docs/product/experience/story-creation.md) | `a link away from an unfinished prompt asks first` |
| Continue the story by an option | [Reading and choosing](../../../docs/product/experience/reading-and-choosing.md) | `a chosen option is answered with the next passage` |
| See a passage written meanwhile without reloading | [Reading and choosing](../../../docs/product/experience/reading-and-choosing.md) | `a passage published elsewhere appears without a reload` |
| Reach the end of a story, and still read it | [Continuing a story](../../../docs/product/story/options-and-choices.md#continuing-a-story) | `a story reaches its end, and is still read` |
| Try again when a step failed | [Reading and choosing](../../../docs/product/experience/reading-and-choosing.md) | `a step that failed is written when tried again` |
| Lose the connection while choosing, and still get the next passage | [Reading and choosing](../../../docs/product/experience/reading-and-choosing.md) | `a choice whose answer is lost is answered with the next passage` |
| Know when live updates are lost | [Reading and choosing](../../../docs/product/experience/reading-and-choosing.md) | `a lost live stream is stated until the browser has it back` |
| Have a picture that a passage offers drawn at its place, by keyboard and in a narrow window | [Reading and choosing](../../../docs/product/experience/reading-and-choosing.md#illustrations) | `an offered picture is asked for and drawn by keyboard, at 320 px and enlarged` |
| Read a story in the light and colors of its scene, and a past passage in its own | [Reading and choosing](../../../docs/product/experience/reading-and-choosing.md#presentation) | `a story page lies in the scene of its passage, and a past passage keeps its own`, `the next passage brings its look, which fades in`, `where less motion is asked for, the next look is there at once` |
| Read and choose under any scene, and without surroundings in forced colors or with art off | [Accessibility](../../../docs/product/policies/accessibility.md) | `the extremes of a scene leave the story page usable at 320 px, enlarged and right to left`, `forced colors and no art show the story without surroundings` |
| Reread an earlier passage | [Journal and return](../../../docs/product/experience/journal-and-return.md) | `the Journal opens an earlier passage in its published text` |
| Read what the story wrote down | [Library](../../../docs/product/storyteller/library-and-workbench.md) | `the Archive opens a document the story wrote` |
| Read it on a phone, and come back to the same place in the list | [Accessibility](../../../docs/product/policies/accessibility.md) | `on a phone an Archive document takes the place of the list` |
| Keep a story private | [Privacy and data](../../../docs/product/policies/privacy-and-data.md) | `a story of someone else is not available` |
| Never spend beyond the allowance | [Charges and spending](../../../docs/product/policies/charges-and-spending.md) | `a used-up allowance begins no story` |
| Become a member | [Membership](../../../docs/product/experience/membership.md) | `a person subscribes, pays and comes back a member` |
| Leave the checkout and come back to the same one | [Membership](../../../docs/product/experience/membership.md) | `a checkout left unpaid is the one Subscribe opens again` |
| Cancel the membership and see when it ends | [Membership](../../../docs/product/experience/membership.md) | `a cancelled membership says when it ends` |
| Learn that a payment failed | [Membership](../../../docs/product/experience/membership.md) | `a failed payment asks the member for attention` |
| Find an unfinished Story Prompt again after the session ended and signing in | [Story creation](../../../docs/product/experience/story-creation.md) | `a prompt being written is there again when its writer signs in after the session ended` |
| Sign out | [Getting around](../../../docs/product/experience/getting-around.md) | `signing out ends the session` |
| Have a closed account back by signing in | [Privacy and data](../../../docs/product/policies/privacy-and-data.md) | `a closed account is restored by its owner signing in, and the other sessions stay ended` |
| Be led to sign in when the session ended | [First contact](../../../docs/product/experience/first-contact.md) | `an ended session leads to sign-in` |
| Share a browser with someone else without mixing the two | [Privacy and data](../../../docs/product/policies/privacy-and-data.md) | `a tab of the account before cannot start a story, and shows none of its draft`, `a soft navigation under another session reloads the whole document`, `signing out in a tab of the account before leaves the newer session, and asks for a reload`, `signing out in one tab hides what another tab shows, without it being touched` |
| Use sign-in and the pages of a signed-in person at 320 px, at 200 % zoom and by keyboard | [Accessibility](../../../docs/product/policies/accessibility.md) | `${name} is usable at ${size}`, one case for each page and size |

## Operator

| A person can | Product page | Proven by |
| --- | --- | --- |
| Find an account they were granted in Control | [Accounts and spending](../../../docs/product/experience/operator-accounts-and-spending.md) | `an operator opens an account from Control` |
| Set what a person may spend, which then holds | [Accounts and spending](../../../docs/product/experience/operator-accounts-and-spending.md) | `a person is held to the limit an operator sets` |
| Freeze a person's spending, who is told that writing is paused | [Accounts and spending](../../../docs/product/experience/operator-accounts-and-spending.md) | `a person whose spending is frozen cannot begin a story` |
| Unfreeze a person's spending | [Accounts and spending](../../../docs/product/experience/operator-accounts-and-spending.md) | `an operator unfreezes an account that was frozen` |
| Send a freeze again whose answer was lost, and have it count once | [Accounts and spending](../../../docs/product/experience/operator-accounts-and-spending.md) | `a freeze whose answer was lost is sent again and counts once` |
| Use the pages of Control at 320 px, at 200 % zoom and by keyboard | [Accessibility](../../../docs/product/policies/accessibility.md) | `Control, ${name}, is usable at ${size}`, one case for each page and size |
| Be the only one with Control | [Operator authority](../../../docs/product/policies/operator-authority.md) | `a person who is no operator has no Control` |

These run against an Admin opened by the tests. That a developer's own setup opens it is proven by the launcher's test, [`local-admin.e2e.ts`](../../../infra/development/local-admin.e2e.ts).

## Not proven yet

- Attaching a library collection to a new story, and reading it in the Archive.
- An operator freezing the whole platform: it would stop the cases that run beside it. The page and the refusal are each proven in their own unit.
- That coming back from managing a membership asks for its state: here Stripe's notice may bring it first. Its unit tests prove it.
- Signing in through GitHub: a test cannot call the provider.
