# Privacy and data

**Type:** product policy. **Owns:** what personal data Storyhand holds, who may see a participant's stories, and what participants are promised about their data. **Does not own:** operators' authority to inspect or act on data ([operator authority](operator-authority.md)), or how data is stored and protected (the system requirements).

## Purpose

People write private stories here, sometimes about things they would tell no one. Their stories and account details must stay theirs.

## Required behavior

### What is personal data

- A participant's account details, Story Prompts, guidance, stories and everything in their Library are personal data that Storyhand holds ([stakeholders](../foundations/stakeholders.md)).
- A visitor using the public demonstration leaves no story and no personal data behind ([first contact](../experience/first-contact.md)).

### What stays in the browser

- What a participant has typed to begin a story and not yet sent stays in that browser tab, so that a reload or a new sign-in does not lose it. Only the same account finds it again. It is gone once the story begins, when the participant signs out, when somebody else signs in there, or when the tab is closed.

### Who sees a story

- A story is private to its participants. No one else can read it, its history, its Library or its media.
- Operators see a participant's private story only with a recorded reason tied to a specific case, under their own authority rules ([operator authority](operator-authority.md)). Seeing an account's status does not include its stories.
- Media from a private story is never exposed at a public address.

### Fiction is not misconduct

- Dark, violent, tragic or unusual fiction in a private story is not, by itself, evidence against the person who wrote it. A villain's dialogue is not the participant's harassment.

### Requests about personal data

- A participant can ask to see, correct, take away or delete their personal data, and the request is handled by people authorized for that purpose.
- Deleting an account's sign-in is not deleting its data. A deletion says plainly what remains, such as records the law requires to be kept, and never deletes another participant's shared history or falsifies a financial record.

> **Needs clarification:** how a request is verified, in what form data is handed over, and whether a participant can delete a single story themselves.

### When an account is deleted

Deleting an account closes it at once and removes its private content after 30 days. `(not built)`

For those 30 days, which are exactly 30 times 24 hours, the person has the account back by signing in and confirming it; a sign-in alone restores nothing. After that nobody can restore it.

What somebody published or shared stays for everybody who uses it, with its full function and history, whatever its author later deletes, hides or withdraws. `(not built)` Only law and safety are exceptions ([what must go, goes everywhere](#invariants)).

| Data | What happens after the deletion |
| --- | --- |
| The account | Marked as deleted at once; for 30 days the person can restore it, then its details are deleted |
| Stories, Story Prompts, guidance, the Library and images | Kept for those 30 days, then really deleted; what is shared with others stays for them ([requests about personal data](#requests-about-personal-data)) |
| A collection shared with others, or public | Stays for them; if it has no Owner left, nobody inherits it. An administrator can name a new Owner whenever that is needed |
| A collection that nobody else is a member of, but that somebody's story uses | Everything up to the newest state that a story took in stays, without telling who made it; what was written after it is deleted |
| A Storyteller profile shared with others, or public | A shared one stays whole, a public one with its current version. What nobody else could read is deleted, except a version that somebody else's story uses. If it has no Owner left, nobody inherits it, and an administrator can name a new one |
| Records of payments, of what was spent on the AI that writes and draws, and of what operators did | Kept for 5 years, or longer where the law requires it, then deleted |
| What the payment service holds about the person, such as name, email and address | Kept with the records of payments if the account ever paid; deleted if it never paid `(not built)` |

A story that others take part in stays also when the account of its last administrator is deleted. The others go on reading and playing as before, nobody takes over by themselves, and an operator can name a new administrator. `(not built)`

Copies in backups are gone within 40 days after that, so about 70 days after the deletion. `(not built)`

## Invariants

- **Private by default.** A story is never visible beyond its participants without a recorded, case-specific reason.
- **One person's request never exposes another.** Handling one participant's data or restriction never opens another participant's private stories or payment details.
- **What must go, goes everywhere.** A text or an image that the law or safety requires us to remove is removed wherever it is kept, also from other people's stories and collections that use it, and those stories say that a source was removed. `(not built)`

## Not required

- Sharing a story publicly: not part of the product yet.
- The exact legal deadlines of each country, including how long its accounting law requires payment records to be kept: checked before the first real customers.
