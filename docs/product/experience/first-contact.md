# First contact

**Type:** experience specification. **Owns:** what a visitor sees and does before they have a story: the landing page, the public demonstration and signing in. **Does not own:** beginning a story ([story creation](story-creation.md)), the list of a participant's stories ([stories home](stories-home.md)), how long the first result may take ([responsiveness](../policies/responsiveness.md)), or what is kept about a visitor ([privacy and data](../policies/privacy-and-data.md)).

## Purpose

A visitor, often someone arriving from the makers' portfolio, should understand what Storyhand is from a living story, not from a feature list, and reach an interesting result without a long wait ([stakeholders](../foundations/stakeholders.md)).

## Required behavior

### Landing

- The landing page shows the promise through a representative living scene: a passage and its options, not a catalogue of features or a character-sheet form.
- It offers two clear entrances side by side: **play a prepared experience** and **write your own story** ([story creation](story-creation.md)), and a way to try the demonstration.
- A participant who is already signed in can still open it, and its entrance takes them to their stories ([stories home](stories-home.md)) in place of signing in. The landing page never sends anyone away by itself; the signed-in experience does not lead back to it.

### The demonstration

- The public demonstration needs no account and calls no paid service. Its content is prepared in advance, not written live.
- It is honest about what it is: the visitor can tell it is a demonstration, not their own story, and nothing done in it becomes a story or is kept. Reloading starts it over.

### Signing in

- A visitor signs in through an external account provider when the product needs an account: to keep a story or to have the Storyteller write.
- A visitor sent to sign in on the way to a page returns to that page once signed in.
- Signing in is a gate, not a place: a participant who is already signed in and opens the sign-in page goes straight on to where they were heading, or to their stories home.
- A visitor may begin writing a Story Prompt before signing in. Signing in keeps that text exactly as written; it is never discarded or replaced.
- When signing in fails or is abandoned, the visitor returns to where they were, with anything they typed still there, and sees what went wrong.

## Invariants

- **The demonstration is not a story.** Nothing done in the demonstration charges anyone, creates a story or is presented as a live Storyteller at work.
- **Typed intent survives sign-in.** A Story Prompt typed before sign-in is never lost by signing in.

## Not required

- A marketing feature grid, onboarding tour or tutorial.
- Accounts with a password managed by the product.
