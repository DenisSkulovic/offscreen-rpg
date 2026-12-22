# The storyteller is its prompt

**State:** Exploring

**Type:** design proposal. **Standing:** revised after design review 01 and the owner's decision of 2026-12-22; focused re-review next.

## Owner decision

2026-12-22: "The storyteller is its prompt, nothing else. The story is its prompt, nothing else." Anything else that shapes the writing is found and scheduled for removal, unless it is an explicit earlier product idea of the owner, which is put to the owner first.

2026-12-21: selecting a Storyteller fills the storyteller prompt, and the participant edits it freely.

## Target

- A story is written from two texts: its Story Prompt and its storyteller prompt. Both reach the writer verbatim. No hidden setting, tag, policy or default stands beside them.
- The storyteller window shows the viewed Storyteller's prompt; Select fills it in and the participant edits it there. The form says when it was edited.
- The story keeps the text it was begun with. Where the two texts differ, the Story Prompt wins; what the story has established wins over both.
- The fixed technical instructions remain, and only those: which tools exist, where files are, and how to submit a passage. They say nothing about style.

## Removed (issue 1, before the prompt is added)

| Removed                                                                                                                 | What it does today                              | Origin                                                                       |
| ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------- |
| Creative defaults of a profile: tone tags, activity emphasis, dramatic rhythm, narrative initiative, surprise character | Sent to the writer twice, never shown           | Agent work, `1597614b3` (2026-12-06); no owner source found                  |
| Creative settings of a story and their overrides                                                                        | Every start stores the same constant            | Same                                                                         |
| The invention permission: five domains, three levels, presets, ceilings                                                 | Every start stores "broad"; no code enforces it | Documentation of 2026-09-24 (`f4fad5743`); no recorded owner statement found |
| Effective settings on step captures and passages, and in inspection                                                     | Copies of the above                             | Same                                                                         |
| `suggestedProfileKey` of a story preset                                                                                 | Read, never used                                | No owner source found                                                        |

Requirements go first: the invention section of `profiles-and-settings.md`, the settings statements of Stories, Storyteller and Story Play, and the glossary. One migration drops the columns.

## Added (issue 2)

`story_configuration` keeps the storyteller prompt as text. Null means the chosen profile revision's own prompt, so existing stories need no backfill.

| Responsibility                                                                              | Owner       | Covered by                                          |
| ------------------------------------------------------------------------------------------- | ----------- | --------------------------------------------------- |
| Keeping the story's storyteller prompt: exactness, replay, erasure, carry-forward on a save | Stories     | Owns a story's configuration, beside the direction  |
| Its bound (8,192 UTF-8 bytes) as one browser-safe schema                                    | Storyteller | STL-3, extended; the same bound as a profile's text |
| Placing it, and the order of precedence, in the writer's instructions                       | Storyteller | STL-6, rewritten                                    |
| Reading a selectable Storyteller's prompt with the catalogue                                | Storyteller | Owns profiles and their reads                       |
| Accepting it with a start; running an attempt on the captured text                          | Story Play  | SP-11, SP-52, SP-53                                 |
| Showing, filling and editing it                                                             | stories-web | STW-43                                              |

From design review 01:

- A step's stored capture holds neither text; the orientation reads them from the immutable configuration.
- The replay comparison treats the field as optional, so stored receipts keep replaying; a literal earlier receipt is tested.
- The text is passed beside the profile, not in the step context, in its own tag. The line that calls it "never an instruction" is replaced by one that lets it direct the writing and nothing else.
- A configuration save carries the text forward while the profile is unchanged. What switching during a story does is open, with that feature.
- An edited prompt is sent with the revision it was filled from.
- The request body limit is raised so a 24,000-character Story Prompt in any script is accepted; it is refused today above 64 KiB.
- Rollout order: migration, Worker, API, Web.

## Decided by the owner, 2026-12-22

- **The five hidden writing guides go.** Every built-in Storyteller carries the same five, and no participant is ever told. Writing guidance of this kind belongs in real skills: until those are built, the requirement stands in the product specification as `(not built)`, and nothing hidden stands in for it.
- **The Morrowind trial content goes** (`content/worlds`, `content/starts`, `content/rules`). Reference material of that kind would later be a Library collection; that is not planned now.

What removing the guides means:

- The guides, and their attachment to the four built-in Storytellers, are deleted. A built-in release may then carry no skill; today it must carry at least one.
- A step whose Storyteller has no skills gets no skill tools, and its instructions do not mention skills.
- Storage, versioning and loading of skills already work and stay, as the base of the feature. What is missing is the participant's side: seeing a Storyteller's skills, reading them, and choosing them. The product specification will say that no skill is ever attached out of sight.

## Kept, as explicit owner ideas

Custom, versioned, shareable Storytellers with a description and portrait (owner direction, 2026-12-05); library collections attached to a story; rules families as a backlog idea.

## Rejected

- **Switching the hidden settings off only when the prompt is edited.** Two behaviors, and a Storyteller that is still more than its prompt.
- **A hidden custom profile per edited story**, or **appending the text to the Story Prompt**: the first litters the participant's Storytellers with copies, the second merges two texts into one.
