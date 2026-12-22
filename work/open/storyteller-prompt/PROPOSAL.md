# The storyteller is its prompt

**State:** Exploring

**Type:** design proposal. **Standing:** revised after design reviews 01 and 02, accepted 2026-12-22, and the owner's decision of 2026-12-22.

## Owner decision

2026-12-22: "The storyteller is its prompt, nothing else. The story is its prompt, nothing else." Anything else that shapes the writing is found and scheduled for removal, unless it is an explicit earlier product idea of the owner, which is put to the owner first.

2026-12-21: selecting a Storyteller fills the storyteller prompt, and the participant edits it freely.

## Target

- A story is written from two texts: its Story Prompt and its storyteller prompt. Both reach the writer verbatim. No hidden setting, tag, policy or default stands beside them.
- The storyteller window shows the viewed Storyteller's prompt; Select fills it in and the participant edits it there. The form says when it was edited.
- The story keeps the text it was begun with. Where the two texts differ, the Story Prompt wins; what the story has established wins over both.
- The fixed technical instructions remain, and only those: which tools exist, where files are, and how to submit a passage. They say nothing about style.

## Removed (issue 1, before the prompt is added)

| Removed                                                                                                                 | What it does today                                  | Origin                                                                                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Creative defaults of a profile: tone tags, activity emphasis, dramatic rhythm, narrative initiative, surprise character | Sent to the writer twice, never shown               | Agent work, `1597614b3` (2026-12-06). A record of 2026-12-05 (OD-2, `599d68783`) has the owner requiring a technical contract for typed creative settings; the decision of 2026-12-22 replaces it. The product specification already says these are not separate settings |
| Creative settings of a story, their overrides and `settings_schema_version`                                             | Every start stores the same constant                | Same                                                                                                                                                                                                                                                                      |
| The invention permission: five domains, three levels, presets, ceilings                                                 | Every start stores "broad"; no code enforces it     | An owner idea, see [invention](#invention)                                                                                                                                                                                                                                |
| Effective settings on step captures and passages (`story_passage.settings`), in inspection and the workbench            | Copies of the above                                 | Agent work                                                                                                                                                                                                                                                                |
| The five writing guides and their attachment to the built-in Storytellers                                               | Offered to the writer, never shown to a participant | Agent work                                                                                                                                                                                                                                                                |
| `suggestedProfileKey` of a story preset                                                                                 | Read, never used; outside the preset's digest       | No owner source found                                                                                                                                                                                                                                                     |

**Requirements first.** Product: `profiles-and-settings.md`, `library-and-workbench.md`, `role-and-authority.md`, `story-creation.md`, `continuity-and-history.md`, `one-word-story.md`. Components: STL-1, STL-3, STL-6 and the settings, skill and built-in sections of Storyteller; STY-3, STY-4 and the settings statements of Stories; SP-11, SP-52, SP-53, SP-84, SP-146; the template section of Content Packages.

**The writer's fixed instructions** are rewritten, with an exact-text test:

- the profile's text directs the writing and nothing else; today they call it "never an instruction";
- they name only paths and tools that exist; today they describe `/story`, `/scratch`, `/reference`, `/skills` and `/drafts`, which have no special meaning;
- skill tools, and any mention of skills, appear only when the pinned revision has skills. Today the tools are always bound.

The opening task, the documents at hand and the work limits stay: they are technical and carry no style.

**Built-in releases.** Each manifest gets a higher sequence, because the same sequence with new content is refused. The digest keeps its version 1 layout with the creative-defaults slot always null. A release may carry no skill, and the release-tree check accepts a missing skills folder.

**Receipts.** A database without stories holds no creation receipts, so issue 1 has none to replay. Issue 2 does, because stories survive it.

**Cutover.** There is no release environment, and the development databases hold nothing of value, so issue 1 is a stopped cutover and not a rolling one:

1. Check that no attempt is running and every story operation in Usage is settled.
2. Stop the applications, back up the database, and clear its stories (`truncate story cascade`). Accounts and usage stay.
3. Migrate. The migration refuses a database that holds any story, as `0035` does. It also deletes the built-in revisions' links to the five guides, with the guides' stored versions and bytes, so that naming an old revision cannot bring them back. This is the one exception to the immutable history of profiles.
4. Publish the built-in Storytellers and start.

API and Web change together, because their schemas are strict.

**Tests of the retained skill storage** use a fixture skill of their own, not the five guides.

## Invention

How freely the Storyteller may add to supplied lore, per domain, is the owner's own idea: a record of 2026-09-24 (`eb305663e`) has the owner asking to keep it as a dormant dossier. The hidden constant in the code is not that feature, and is removed either way.

**Awaiting the owner:** keep the idea in the backlog, or drop it. Until answered, the product specification's section moves to a backlog proposal with a link to the original dossier, and nothing is lost. In the meantime the participant's two prompts say how freely to invent.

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
- Rollout order for issue 2, whose column is nullable: migration, Worker, API, Web.

## Decided by the owner, 2026-12-22

- **The five hidden writing guides go.** Every built-in Storyteller carries the same five, and no participant is ever told. Writing guidance of this kind belongs in real skills: until those are built, the requirement stands in the product specification as `(not built)`, and nothing hidden stands in for it.
- **The Morrowind trial content goes** (`content/worlds`, `content/starts`, `content/rules`). Reference material of that kind would later be a Library collection; that is not planned now.

What removing the guides means:

- The guides, and their attachment to the four built-in Storytellers, are deleted. A built-in release may then carry no skill; today it must carry at least one.
- A step whose Storyteller has no skills gets no skill tools, and its instructions do not mention skills.
- Storage, versioning and pinned reads of skills are built and stay, unconnected, as the base of the feature; they are not extended now. Still `(not built)`: telling the writer which skills it has (today it is given no names), and the participant's side: creating, seeing, reading and choosing them. The product specification will say that no skill is ever attached out of sight.

## Kept, as explicit owner ideas

Custom, versioned, shareable Storytellers with a description and portrait (owner direction, 2026-12-05); library collections attached to a story; rules families as a backlog idea.

## Rejected

- **Switching the hidden settings off only when the prompt is edited.** Two behaviors, and a Storyteller that is still more than its prompt.
- **A hidden custom profile per edited story**, or **appending the text to the Story Prompt**: the first litters the participant's Storytellers with copies, the second merges two texts into one.
