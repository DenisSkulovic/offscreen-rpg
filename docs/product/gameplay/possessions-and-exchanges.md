# Possessions and exchanges

Offscreen RPG tracks what characters **hold** and what **changes hands** only when later play depends on it. Narration may describe pockets full of coin or shelves of oddments; those descriptions need not become authoritative counts until a choice, bargain, or rule admission makes quantity matter. When settlement is required, both sides of an exchange must update together through a **supported** path—never through prose alone, never twice because something retried.

**Owns:** when possession identity and quantity become consequential; how holdings are recorded; accepted gift, favor, barter, or purchase settlement; idempotency on retry.  
**Routes elsewhere:** who and what earn durable identity → [Worlds and characters](worlds-and-characters.md#people-objects-and-capabilities). Authority to commit effects → [Rules](rules.md#authority-split). Situation and bargain admission → [Actions and commitments](actions-and-commitments.md#judgment-chance-and-possessions). Record kinds, recap, and forks → [Continuity](continuity.md#six-kinds-of-record). Spatial portrayal without moving stock → [Space and movement](space-and-movement.md).

**Selected** claims below are ratified product intent for this refoundation. **Illustrative** examples show behavior without mandating content. **Deferred** items name backlog or unsettled design without selecting mechanics here. **Observed** notes describe current implementation scope where it differs from the long-term target.

## Ownership and quantity

A **consequential possession** keeps stable identity when trade, recognition, or enforcement must refer to the same object again—a named spear, a marked deed, a companion’s gift—not every cup mentioned at a table. Scene dressing can stay atmospheric until stakes attach, as [Worlds and characters](worlds-and-characters.md#sparse-world-three-layers) describes for people and objects.

**Holdings** state who presently has authority over a consequential item or counted resource. **Authoritative quantity** lives in admitted mechanical state, not in a lossy document edit or a summary paragraph. A compact possession list may suffice until counts matter; when they do, the engine must honor arithmetic that downstream choices rely on.

**Illustrative — normal:** The player is told they carry five coins. Later they pay three for passage. Without simulating every merchant in town, play records **two** coins remaining because the spend was admitted through validated settlement.

**Illustrative — adverse:** A canonical-document edit or recap paragraph “fixes” the story by writing that five coins are still in the purse after a supported spend. That descriptive write does not restore stock. **Descriptive writes—including canonical-document edits that merely describe fiction—never settle a protected transfer.** See [Authority split](rules.md#authority-split).

Contextual bargains (coins, barter, favor) need **consistent recording**, not a universal price system. Gifts, favors, and promises can matter without monetary valuation. Capacity rules, merchant economies, and generalized trade simulation are **deferred** until play needs them; this page does not promise a full economy or a new persistence writer. Livelihood and wage questions remain backlog proposals with no currency obligation here.

## A worked exchange

An **accepted exchange** updates **both sides consistently** in one atomic commit with the passage that admits it: what leaves the giver, what the recipient gains, and any counted adjustment on each side. Settlement must be **two-sided**, **atomic**, and **idempotent** on the supported path—replaying the same admitted operation must not apply the transfer again.

**Illustrative — normal (counts):** Holder has five coins; admitted purchase spends three. Authoritative state shows two coins afterward. A network or client **retry** of the same settled commit must not debit three more coins or grant the good twice.

**Illustrative — normal (gift):** A coat passes to a patron who already earned durable identity. Promotion of patron and coat stands; later scenes respect the gift without re-running the transfer.

**Illustrative — adverse:** A gift or purchase **commits twice** because the client resubmits after a timeout though the server already settled, or because narration runs ahead of validation. That violates idempotency; supported settlement paths must refuse duplicate application.

**Illustrative — adverse:** Storyteller prose says “you hand over the payment and pocket the key” without a validated `item.transfer` (or equivalent supported effect). **Prose must not settle property.** The player’s selection and application-validated effects create or transfer possessions; a narrative sentence alone does not move inventory. Judgment may contextualize whether a bargain is plausible; admission and recording belong under [From intention to continuation](actions-and-commitments.md#from-intention-to-continuation) and [Rules](rules.md#authority-split).

Proposed trade either uses a **supported settlement path** or is refused. If the pinned package does not admit the effect, the game holds or narrows; it does not invent a shadow transfer in text.

```mermaid
sequenceDiagram
  participant Player
  participant Engine
  participant Holders
  Player->>Engine: admit passage + selection
  Engine->>Engine: validate two-sided effects
  alt supported
    Engine->>Holders: atomic update both sides once
  else unsupported or duplicate
    Engine-->>Player: refuse or no-op retry
  end
```

**Observed:** The live slice records item creation and transfer (`item.create.v1`, `item.transfer.v1`) with ordered effects committing alongside the passage. Those mechanisms illustrate product rights; they do not redefine them and are not a promise of generalized trade.

## Limits and related concepts

The **selected** target emphasizes **meaningful possession continuity**, not equipment slots, carry-weight arithmetic, or merchant stock simulation. Exact extents of counted resources remain to be chosen; worlds without money or wage labor stay valid. Do not treat this article as selecting currency, capacity, or profession systems.

**Cinematic presentation** and scene staging may mention wealth or gear; they **cannot** move possessions or change holders by portrayal alone—that boundary is shared with [Space and movement](space-and-movement.md) and [Places, scenes and cinematic presentation](space-and-movement.md#places-scenes-and-cinematic-presentation).

A **recorded object** in [Continuity](continuity.md#six-kinds-of-record) keeps identity through trade and movement. A **derived summary** aids retrieval; it does not transfer goods or mint actors. Recap and reload must not silently undo a committed gift, purchase, or spend—coins spent stay spent unless an admitted fork or correction path explicitly allows otherwise under the same authority rules as the original commit.

Whether an action succeeds and how possessions change remain **different questions**: not every mundane hand-off needs a roll; when a roll or check gates admission, its result constrains the story rather than being ignored, as [Judgment, chance and possessions](actions-and-commitments.md#judgment-chance-and-possessions) states.

**Negative (failure gate):** a gift or purchase must not commit twice; a recap must not restore coins; prose must not settle property. Do not double-refund spent stock on retry; do not promote every mentioned noun to a tracked holding; do not promise generalized trade economy or a parallel document writer for quantities.