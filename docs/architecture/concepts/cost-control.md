# Cost control

**Type:** cross-cutting concept view. **Concern:** how is money spent on model providers kept within every limit, charged once, and never lost track of when something fails?

**Requirements it satisfies:** [financial integrity: required behavior](../../system/financial-integrity.md#required-behavior) and [invariants](../../system/financial-integrity.md#invariants), and the [Usage invariants](../../../packages/commerce/usage/REQUIREMENTS.md#invariants).

## How it works

- **One authority.** [usage](../../../packages/commerce/usage/README.md) is the only unit that decides whether a task may spend. Every other unit asks it, inside its own transaction.
- **Consent before spending.** Every command that can spend is preceded by a server-signed quote; the participant's command carries consent to it ([continuing a story](../runtime/continuing-a-story.md)).
- **Whole-task envelope.** Admitting a task opens one financial operation whose cap is split into one allocation per route (kind of usage, supplier, model). The cap bounds what the task may reserve and settle; it is not compared with what a limit has left.
- **Admission by what is spent.** An opening reads the account's and the platform's limits on all spending and on the allocation's kind of usage, supplier and model, over their lifetime, calendar or recurring windows. It is admitted while the settled cost of each is below its amount; an account with no allowance is not admitted, and platform limits are optional. Three open tasks of one mode and purpose are the most an account may have, counted from the operations under the account's row. A limit can therefore be passed, by less than the caps of the tasks that could still cost something, and a running task is not told.
- **Meters, not policies, hold the money.** Usage keeps settled money per payer and scope whether or not a limit exists, so a new limit counts past spending without any preparation. The meters also still keep the amounts of open operations, which no decision reads; that goes in two more releases (not built, [issue 631](https://github.com/DenisSkulovic/offscreen-rpg/issues/631)): first nothing writes it, then the column goes.
- **Freeze.** An operator's freeze of an account or of the platform is an append-only record Usage reads under the same lock: opening, reserving and authorizing refuse while frozen, so a running step stops at its next call, and what was already authorized settles as usual.
- **One send per authorization.** Each model call is reserved within its route's allocation (a call on a route that was not admitted is refused before it is sent), authorized once (a repeated authorization is refused), sent once without retrying at the transport, and settled at once with its cost. No provider call runs inside a financial transaction.
- **Unknown is not zero.** A model call's cost is recorded as soon as its reply ends: the supplier's stated figure, else an estimate from its token counts or the whole reservation, marked as an estimate. An image job whose supplier states no cost is recorded at its quote. An unusual cost is logged as a warning and holds nothing back.
- **Modes.** Live and scripted execution are separate modes with separate limits, so scripted development never touches live money. Tasks spend concurrently in either mode: one lock serializes Usage's changes.
- **Failed steps.** What a step's calls cost counts against the account's and the platform's limits however the step ended; a call never sent costs nothing (USG-7, USG-111).
