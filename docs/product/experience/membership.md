# Membership page

**Type:** experience specification. **Owns:** what a signed-in participant sees and can do on their membership page, in every state. **Does not own:** what can be bought and the promises about it ([membership and payments](../policies/membership-and-payments.md)), or the payment service's own pages.

## Purpose

One place where a participant sees whether they are a member and starts or manages their membership.

## Required behavior

- The page is under the participant's account, at `/account/billing`, reached from the account page ([getting around](getting-around.md)), and shows only their own membership.
- **Not a member.** The page says so and offers **Subscribe**, which opens the payment service's checkout page for the monthly membership. Before the button, it says that the membership renews monthly by itself and can be cancelled at any time on this page.
- **Checkout in progress.** When the participant left checkout without finishing, Subscribe opens the same checkout again until it expires, never a second one.
- **Returning from the payment pages.** When the participant comes back from checkout or from managing their membership, the page asks the payment service for the membership's state and shows that. Until the service confirms a payment it says the membership is being confirmed, not that it is active. When the page gets no answer, a member still sees the membership as last known, and that it could not be confirmed.
- **Member.** The page says the membership is active and when the next payment comes or, if it was cancelled, when it ends. It offers **Manage membership**, which opens the payment service's management page.
- **Needs attention.** When a payment failed or needs the participant's action, the page says so and offers Manage membership.
- **Ended.** When the membership ended, the page says so and offers Subscribe again, with what it says before that button to somebody who is not a member. It also offers, less prominently, the management page with the invoices.
- **Still being ended.** While an earlier membership is still being ended, the page says only that, in place of the membership's state: the participant cannot subscribe or manage it yet, and reloads the page in a few minutes. It offers no button.
- **Unavailable.** When payments are not set up on this deployment, the page says that membership is not available, with no actions. When the page cannot reach the service, it says that it could not load the membership and offers to try again; it never guesses a state.
- The page states that payments run in test mode and no real money moves, for as long as that is true.

## Not required

- Showing invoices, receipts or payment methods in Storyhand: the payment service's management page shows them.
