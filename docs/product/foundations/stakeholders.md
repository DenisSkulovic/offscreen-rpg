# Stakeholders and context of use

**Type:** stakeholders and context of use. **Owns:** who uses Storyhand or is affected by it, their goals and constraints, the environment they use it in, and their summary journeys. **Does not own:** requirements (each journey step is specified by the document it links), screens, or what staff are permitted to do ([operator authority](../policies/operator-authority.md)).

## User classes

### Participant

A person who co-creates a story with the Storyteller, steering it through the options it offers ([vision](vision.md#the-storyteller-writes-participants-steer)).

- **Goals:** start a story quickly, from a prepared experience or from their own idea; read a story that is worth reading; steer it without having to write it; come back days or weeks later and find it exactly as they left it; reread its history; later, fork it from any past passage and invite friends into it.
- **Constraints:** they are not writers and do not want to fill in forms or character sheets before anything happens. They have limited patience for unexplained waiting, and the Storyteller can take up to a minute or more to write. Their sessions may be a few minutes or a long evening, with long gaps between them.
- **Co-op:** a story has participants. In the first iteration a story has at most one; every participant goal above is meant to hold for each participant of a shared story later ([vision](vision.md#shaped-for-co-op-from-the-start)).

### Visitor

A person who has not signed in, including someone arriving from the makers' portfolio.

- **Goals:** understand within moments what Storyhand is, from a representative story rather than a feature list; try it without commitment; if they sign in, keep whatever they had already typed.
- **Constraints:** no account, little time, no reason yet to trust the product. A portfolio visitor may never return, so the first interesting result has to arrive without a long wait.

### Operator

A member of the team that runs Storyhand: support, engineering, Storyteller and world operations, product, finance, growth, trust and safety, security and access administration, leadership. One person may do several of these jobs. A developer is an operator who needs to see everything the Storyteller does, including its workspace and Library, to understand why a story turned out as it did.

- **Goals:** understand, support, govern and protect Storyhand and the business behind it, without a shadow database or ad-hoc queries against live data.
- **Constraints:** one person may do several jobs, and today the makers do all of them. A job is a goal; the operator experience pages specify what serves it, and a job grants nothing ([operator authority](../policies/operator-authority.md)).

**Jobs.**

| Job                      | What the operator is trying to do                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Locate a subject         | Find an account, story, operation, case or incident and follow grounded links                                                         |
| Explain an outcome       | Tell apart an account restriction, an exhausted allowance, a delayed operation, a model failure, a rules decision and a display fault |
| Help without corrupting  | See what the participant experiences, investigate, and carry out only a bounded, permitted remedy                                     |
| Operate the live product | See which rules and Storyteller configuration affect which stories, and detect a regression                                           |
| Control spending         | Understand allowances, spending limits and provider cost                                                                              |
| Steward trust            | Keep access to private data bounded, handle reports and privacy requests, and recover from a staff mistake                            |
| Learn                    | Connect arrival, retention, quality, reliability and cost without treating every number as live or causal                             |

**Personas.** A persona is the job a person does on a shift, described by the question they bring:

| Persona              | Everyday question                                                    |
| -------------------- | -------------------------------------------------------------------- |
| Customer support     | What is wrong for this account, and what low-risk remedy is allowed? |
| Customer success     | Where is this relationship stuck, and how does it move?              |
| Engineering          | What did this operation actually do?                                 |
| Story operations     | Which Storyteller and rules behavior is live, and for whom?          |
| Finance              | What is owed, charged and exposed?                                   |
| Product              | How do people arrive and leave?                                      |
| Trust and privacy    | Is this restriction or data request handled fairly?                  |
| Marketing and growth | Who may be offered what?                                             |
| Access governance    | Who can do what, and who did it?                                     |
| Leadership           | Is the service and the business healthy?                             |

### Owner

The makers, who decide what Storyhand is and fund it.

- **Goals:** an experience they want to have themselves; a portfolio work that shows careful engineering of persistent state, model orchestration, context management and cost control; spending that stays within what they decide.
- **Constraints:** a small team, a limited budget for model use, and no production operations staff.

## Roles one person may hold

The same human may be a participant, the payer for a story, an operator and the owner at once, and a participant's story may follow a character that is not them. These are distinct roles, each with its own rights; holding one never grants another. The [glossary](glossary.md) defines each.

## Affected parties

| Party                                 | How Storyhand affects them                                                                                                                                                              |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Participants, as people               | Their account details, their prompts and their stories are personal data that Storyhand holds ([privacy and data](../policies/privacy-and-data.md))                                    |
| Co-participants in a shared story     | What one participant writes or chooses becomes visible to the others in that story                                                                                                      |
| People and works that stories draw on | A story may be set in, or borrow from, existing fictional worlds and real people. Guardrails for that are an open question for later ([content safety](../policies/content-safety.md)) |
| Model providers                       | They receive story text to write with, under their own terms                                                                                                                            |

## Context of use

- **Where:** a web browser on a desktop or laptop computer. Phones and tablets are a later context, not part of the first iteration.
- **Language:** the interface is in English; a story may be written in any language ([configuration](../story/configuration.md#the-storys-direction)).
- **Connection:** an ordinary home or mobile connection that can drop during a long wait.
- **Rhythm:** short and long sessions, with gaps of days or weeks. Nothing happens to a story while its participants are away ([vision](vision.md#what-storyhand-is-not)).
- **Operators:** a desktop browser, separate from the participant product; today the makers, operating a development deployment.

## Summary journeys

Each step links the document that specifies it once that document exists.

**A participant's first story.** Arrive, choose a prepared experience and press Play, or describe any story in one Story Prompt ([story creation](../experience/story-creation.md)). Read the opening passage. Choose one of the options offered, and watch the Storyteller research and write ([reading and choosing](../experience/reading-and-choosing.md)). Read the continuation, choose again, and leave whenever they like.

**A participant's return.** Come back days later to the list of their stories ([stories home](../experience/stories-home.md)), open one, and continue exactly where it stood. Reread earlier passages in its history ([journal and return](../experience/journal-and-return.md)).

**Later capabilities.** Fork a story from a past passage into a separate continuation; invite a friend into a story and steer it together.

**A visitor's first minute.** Land on a representative story, understand the promise, try it, and sign in without losing what they had typed ([first contact](../experience/first-contact.md)).

**An operator's investigation.** Open one story, see what the Storyteller read and wrote and why, and explain an outcome to a participant without changing the story (investigation ([operator investigation](../experience/operator-investigation.md))).
