# Vision

**Type:** vision. **Owns:** why Storyhand exists, for whom, the design pillars that settle product trade-offs, and what the product is not. **Does not own:** any feature, rule, screen, increment or status; the documents that own those cite the pillars below by heading.

## What Storyhand is

Storyhand is an experience of co-creating any story you want with a writer. The Storyteller writes; you take part as the hand of god, steering the story through the options the Storyteller offers. It is not a game: there is no gameplay to master, no win condition, and no fixed genre. You can make it a D&D adventure, explore what a sequel to a beloved saga might be, or live a day as a cartoon character. Whatever the story, the Storyteller writes it and you shape where it goes.

The continuing unit is the story. A story may follow an individual, an ensemble, a fellowship, a colony, successive rulers, competing factions, a family across generations, an observer, a place, an abstract phenomenon, or an evolving mixture. It need not keep any one protagonist, or even contain conventional characters. Ordinary stretches and dramatic ones both belong.

The promise is a story that stays true to itself, not a chat window that forgets. The Storyteller researches and writes from the story's own durable sources, and each published passage is a faithful point in the story's history that can be revisited as it was.

## Why it exists

An ordinary chat with a language model can tell a story, but it forgets, contradicts itself, and loses the thread. Storyhand exists to give a story what that chat lacks: a writer that keeps a durable body of knowledge about its world, a history that stays true, and participants who can steer it without having to write it themselves.

The makers build it as an experience they want to have, and as a portfolio work: a hosted link where a visitor reaches a story, makes a meaningful choice, and sees it continue.

## Who it is for

- **Participants:** people who want to co-create a story with a writer, from a short adventure to a long saga. The first iteration has at most one participant per story; the product is shaped for several from the start.
- **Operators:** the people who run the product, support its participants and keep it safe.
- **Portfolio visitors:** people who meet the product through its makers' portfolio and should reach an interesting result without a long wait.

[Stakeholders and context of use](stakeholders.md) owns each group's goals, constraints and journeys.

## Design pillars

Each pillar settles trade-offs. When two designs both satisfy the requirements, the one that better serves these pillars wins.

### The Storyteller writes; participants steer

The Storyteller is the writer. Participants steer through the options it offers. Offering options is the default, not a condition of a passage: a passage may offer none, and reading on is also a way to take part. Participants steer from wherever the story places them: through a character, several characters, a group or an institution, or from above the story as the hand of god. Identifying with a character does not mean controlling it, and seeing a viewpoint does not grant that viewpoint's decisions or knowledge. Co-creation is not unrestricted control: participants steer within the story's accepted configuration and the rules it enables.

### Narration belongs to the writer

The Storyteller may use every instrument a writer of creative works uses: first or third person, one focal subject or alternating viewpoints, a narration that splits and rejoins, a change of scale from a conversation to a war or a dynasty, history told as legend or chronicle, abstraction. Time is one of those instruments. The writer may leap forward, return to the distant past, or tell how a place came to be what it is now, as freely as a novelist does. The story's time moves only in its telling.

### The story is the continuing unit

A story outlives any one character, viewpoint or cast. Actors may join, leave, die, change allegiance or return, and losing the initial cast does not by itself end the story.

### Shaped for co-op from the start

Storyhand is a co-op experience whose first iteration allows at most one participant per story. It is not a solo experience that may later grow co-op. Every rule is stated for the participants of a story, never for a single user as the only possible one. Inviting friends into one story is the direction of the product, with or without mechanics, and nothing built now may make that direction harder.

### History is exact and persistent

What was published stays as it was published. A published passage is a durable point in the story's history that can be revisited as it was, and from which an independent continuation can be forked that inherits nothing from what came after it. Reading history never changes the story.

### The Storyteller is an investigative author

The Storyteller is the author of a story's evolving body of knowledge (its history, geography, people, cultures and possibilities), not a passage generator with a memory attached. It keeps that knowledge in its own workspace and Library, researches before it writes, and stays rooted in what the story has actually established.

### Rules the story enables are not overridden by prose

A story may enable a rules family such as D&D. Where it does, those rules decide what they govern (checks, chance, abilities, possessions) and prose cannot override them. Where it does not, the Storyteller invents no hidden character sheet. Permissions and spending are never decided by the Storyteller.

### Choices are independent

Narrative-only or a supported rules family, narrative form and Storyteller style are separate choices. Selecting one never forces another. A story without mechanics is a full story, not a lesser one.

### The engine is creatively unopinionated

The engine has no preferred amount of action, quiet, comedy, danger, momentum or closure. Those qualities come from the selected Storyteller, the story's direction and what the story has already established. A dull, contemplative, chaotic or frantic Storyteller is valid when it matches its declared configuration. Quality is judged against the story's own commitments, not against a generic idea of good pacing.

### The world is sparse and world-neutral

The core assumes no human body, profession, economy, geography or inventory. Any setting, any kind of being, any mixture must be possible. The world feels inhabited without simulating everyone in it: people, places and things are established when they matter and remembered once they matter.

### The experience is a story, not a console

Opening the product should feel like returning to a story. The screen centers the current passage and the options actually available now; it is not a dashboard of systems. The experience never fakes: while the Storyteller works, the participant sees what it is actually doing, and what is shown as happening is happening.

## What Storyhand is not

- **Not a game.** There is no gameplay, no score, no win or loss, and no mechanics unless a story enables a rules family.
- **Not a role-playing game by definition.** Playing a character is one way to take part, not the product's shape.
- **Not a world that lives without you.** The story does not progress while its participants are away; it moves when it is co-created.
- **Not an LLM-led chat.** A model never decides permissions or spending, and never overrides rules a story enables.
- **Not a world simulation.** There is no background schedule of everyone's lives, and no agent per person, place or faction.
- **Not a fixed genre or mode.** There is no mandatory setup taxonomy; D&D is one optional rules family, not the product's ontology.
- **Not organized in chapters.** A story changes tone, pace and focus without passing through a fixed literary container.
- **Not a house style.** The engine never installs one idea of good storytelling as a hidden director.
- **Not a back office for everything.** The operator product does not replace specialized services for payments, email, monitoring or analytics; it relies on them ([operator service health](../experience/operator-service-health.md)).
