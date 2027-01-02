# State and data in the browser

**Type:** cross-cutting concept view. **Concern:** where does each piece of state live on a page, how does a screen get its data and stay current, and what happens to all of it when the session ends?

**Requirements it satisfies:** [what a response carries](../../system/privacy-and-data-lifecycle.md#what-a-response-carries) and [what a browser keeps](../../system/privacy-and-data-lifecycle.md#what-a-browser-keeps), [a browser never acts under another session](../../system/identity-and-access.md#authentication), [unknown outcomes](../../system/durability-and-recovery.md#required-behavior).

## How it works

- **Every piece of state has one owner.** There is no general store. What the server knows is in the query cache, what an address can say is in the address, and what only this screen knows is in the component.
- **One query cache for one session.** The layout of the signed-in area opens an owner scope ([authn-web](../../../packages/web/authn/README.md)) with one TanStack Query client. Every key names the owner tag, which marks the session and not only the person. The scope sets how fresh a read is and how often it is tried again; a feature states only its exceptions.
- **The server renders the first read.** A page checks the session, reads through the same query definition the browser uses, and sends the filled cache with the HTML. The screen then finds its data as if it had read it itself. The other screens read first in the browser and start with a loading state.
- **The browser talks to the API directly.** The reads and commands of every feature go through [web-http](../../../packages/web/http/README.md); signing in and out uses the client of the sign-in library. Next.js renders pages and is no second backend.
- **A change is a hint, and the truth is read.** One event stream for each open story says only that something changed. The screen marks its entry as out of date, and the query reads it again. While something is being written or drawn, reading at intervals covers a stream that is missing.
- **A command that starts writing is written down before it is sent.** For a start, a choice, a retry, a setup and a beginning, the tab keeps what was asked in `sessionStorage`. A request for a picture has no such record. After a lost answer or a reload the screen finds the record, reads the story, and says that the outcome is unknown until a read settles it. It never sends again by itself.
- **The end of a session takes the page and its cache with it.** The scope cancels its reads, stops its commands, clears the cache and replaces the page with a notice. What the tab keeps in storage stays until the person signs out on purpose, another account or session removes it, or the tab closes. The tabs of one browser tell each other through a `BroadcastChannel`.

## Where state lives

| State                                          | Owner                                       | Ends                                          | Example                                              |
| ---------------------------------------------- | ------------------------------------------- | --------------------------------------------- | ---------------------------------------------------- |
| What the server knows                          | The query cache                             | With the session; most entries 5 minutes after their last use | The story view, the list of stories                  |
| What is selected                               | The address                                 | With the address                              | The passage and document open in the archive         |
| What is being typed or is open                 | The component, `useState`                   | When it leaves the page                       | An open picture, a changed Story Prompt              |
| Typed text of a story that is not begun        | `sessionStorage`, under the account         | On use, sign-out or closing the tab           | The prompts on New Story                             |
| A recorded command without a known outcome         | `sessionStorage`, under session or account  | When an answer or a read settles it, or as above | A choice whose answer was lost                       |
| Preferences of the device                      | `localStorage`                              | Never by itself                               | Which developer panels are open                      |
| What many parts need and never changes         | React context                               | With the session                              | The owner scope                                      |

## One story page, from its address to a new passage

```mermaid
---
title: An open story page learns of a new passage
---
sequenceDiagram
    participant B as Browser
    participant W as Web server
    participant A as API
    B->>W: open /stories/:id
    W->>A: GET /api/me, then the story
    A-->>W: session, story view
    W-->>B: HTML and the filled query cache
    B->>A: open the event stream
    A-->>B: stream is open
    B->>A: GET the story, for what changed meanwhile
    Note over B: the participant chooses an option
    B->>B: write the command down in the tab
    B->>A: POST the choice
    A-->>B: 202 accepted
    B->>B: remove the record
    B->>A: GET the story: it is being written
    A-->>B: hint: something changed
    B->>A: GET the story: the new passage
```

## When something fails

| What fails                          | What the page does                                                                                    |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------- |
| The first read on the server        | The page is sent without it, and the browser reads                                                    |
| A later read                        | What was read before stays, with a note and "Try again"                                               |
| The event stream                    | The page says that progress may be out of date, reads at intervals while something is being written, and connects again         |
| The answer to a recorded command    | The record stays, the story is read once, and the person decides whether to check or to send it again |
| The session, in this or another tab | The scope ends, and nothing private stays on the page                                                 |

How a screen, hook or query is written is a [rule](../../../.agents/stacks/web/stack-web.md), and so is [which cache answers](../../../.agents/stacks/web/web-data.md#which-cache-answers). Why TanStack Query and Next.js were chosen is in records [0002](../../decisions/0002-react-next-client.md) and [0005](../../decisions/0005-next-react-web.md).
