# packages/web/http requirements

- **ID prefix:** `WH`
- **Kind:** web package
- **Owns:** how web code asks the API: what a call sends, when its answer counts, its deadline and its end, the error it reports, which failures mean that the session is gone or that a read may be repeated, and keeping an event stream open.
- **Does not own:** addresses, answer schemas, wording, cache keys and what an event means (the calling package), which session a page belongs to and the policy of reads and commands ([authn-web](../authn/REQUIREMENTS.md)), the host's own session read ([Web](../../../apps/web/REQUIREMENTS.md), WEB-10), routes and problem codes ([API](../../../apps/api/REQUIREMENTS.md)).

## Purpose

One small transport on the browser's own `fetch` and `EventSource`, so that no web package writes one itself ([transport](../../../.agents/rules/web-data.md#transport)).
Consumers: `admin-web`, `authn-web`, `billing-web`, `library-web`, `stories-web`, `story-play-web`, `story-workbench-web` and the Web application.

## Promises

- **WH-P1** **Private things go only to our own server.** A screen can ask only our own application. What keeps a person signed in goes nowhere else, and screens never handle it. No answer is left in the browser's own cache, and an error does not repeat what was asked or answered.
  For: [the session credential](../../../docs/system/identity-and-access.md#authentication), [server code and secrets stay on the server](../../../docs/system/security-boundaries.md#secrets-and-credentials), [private responses](../../../docs/system/privacy-and-data-lifecycle.md#what-a-response-carries).
- **WH-P2** **Every question says for whom it is asked.** Each call and each stream names the session its page was opened under, so the server can refuse a page of an earlier one. Every screen recognizes that refusal in the same way.
  For: [a browser never acts under another session](../../../docs/system/identity-and-access.md#authentication), [the API](../../../apps/api/REQUIREMENTS.md) (API-23, API-24), [authn-web](../authn/REQUIREMENTS.md) (AW-17).
- **WH-P3** **An answer is what was agreed, or it is a failure.** A screen gets only an answer that has the agreed form. Anything else is a failure that says what is known: what the server refused, that no usable answer came, or that the question itself was wrong.
  For: [input is validated at every boundary](../../../docs/system/security-boundaries.md#trust-boundaries), [unknown outcomes](../../../docs/system/durability-and-recovery.md#required-behavior), [transport](../../../.agents/rules/web-data.md#transport).
- **WH-P4** **Nothing is sent twice by itself.** A call goes out once. Only a read may be asked once more, and only after a failure that may pass.
  For: [a client never submits a command again by itself](../../../docs/system/durability-and-recovery.md#required-behavior), [authn-web](../authn/REQUIREMENTS.md) (AW-20).
- **WH-P5** **No question without end.** Every call has a limit on its time and on the size of its answer, and ends when the one who asked gives it up. What was given up before it began is not sent.
  For: [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [Web](../../../apps/web/REQUIREMENTS.md) (WEB-48).
- **WH-P6** **Live changes keep coming.** A page that hears of changes hears of them again after the server refused it for a while, without anybody reloading it. Many pages do not all come back at the same moment, and one that nobody looks at waits with coming back until somebody does. When the page is left, its stream ends.
  For: [live changes](../../../.agents/rules/web-data.md#live-changes), [Story Play screens](../story-play/REQUIREMENTS.md) (SPW-50), [the workbench](../story-workbench/REQUIREMENTS.md) (SWB-28).
- **WH-P7** **One way to ask.** Every screen, and every page that our server prepares, asks in the same way. So the promises above hold for all of them, and a refusal looks the same wherever it arrives.
  For: [transport](../../../.agents/rules/web-data.md#transport), [authn-web](../authn/REQUIREMENTS.md), [Web](../../../apps/web/REQUIREMENTS.md).

## Interface

### Offers

| Name                            | Kind     | Statements                                                     |
| ------------------------------- | -------- | -------------------------------------------------------------- |
| `requestJson`                   | function | WH-1 to WH-5, WH-8, WH-10 to WH-20, WH-22, WH-32, WH-33, WH-37 |
| `requestJson` of `./server`     | function | The same without WH-8, and WH-6, WH-7                          |
| `ApiError`, from both entries   | class    | WH-13, WH-16, WH-17, WH-20                                     |
| `isOwnerRefusal`                | function | WH-23                                                          |
| `retryTransientOnce`            | function | WH-27, WH-28                                                   |
| `problemSchema`                 | schema   | WH-26                                                          |
| `WRITE_DEADLINE_MS`             | constant | WH-14: the deadline of a command                               |
| `keepStreamOpen`                | function | WH-1, WH-29 to WH-31, WH-34 to WH-36, WH-38                    |
| `JsonParser`, from both entries | type     | WH-10: what a caller gives as a schema                         |

### Errors

The third column speaks of a command; a read changes nothing.

| Error                            | Means                                                           | What changed                       | Statements   |
| -------------------------------- | --------------------------------------------------------------- | ---------------------------------- | ------------ |
| `TypeError`                      | The path, the origin, a header value or the body cannot be sent | Nothing; nothing was sent          | WH-1, WH-5   |
| The caller's own abort reason    | The caller gave the call up                                     | Nothing if before it, else unknown | WH-15, WH-32 |
| `ApiError` `transport`           | The connection was lost, or the server redirected               | Unknown                            | WH-16, WH-17 |
| `ApiError` `timeout`             | The deadline passed                                             | Unknown                            | WH-14, WH-16 |
| `ApiError` `response_too_large`  | The answer is over its limit                                    | Unknown                            | WH-22        |
| `ApiError` `malformed_response`  | The expected status, with a body that is not the agreed one     | Unknown                            | WH-11        |
| `ApiError` `unexpected_status`   | A success other than the expected one                           | Unknown                            | WH-12        |
| `ApiError` `invalid_problem`     | A failure status whose body is not an error of the API          | Unknown                            | WH-13        |
| `ApiError` with the API's `code` | The API refused or failed, for the reason the code names        | What the API says of that code     | WH-13        |

### Configuration

None: the package reads no setting; its limits are constants of the source ([Bounds](#bounds)).

## Required behavior

### Sending a call

- **WH-1** Only a path under `/api/` of the page's own or the given origin is requested.
  A path that leaves `/api/`, as written or percent-decoded, an absolute or protocol-relative URL, a backslash, a fragment or a control character is refused before anything is sent.
  Without it, a crafted identifier could lead a call elsewhere. (for WH-P1)
- **WH-2** Every call carries the caller's owner tag as `X-Offscreen-Owner`, which no other option can replace or remove. (for WH-P2)
- **WH-3** When the caller supplies a quote token, its reference to a price that was quoted, the call carries it as `X-Offscreen-Quote`; otherwise there is no such header. (no reason found)
- **WH-4** A call with a body sends it as JSON, with `Content-Type: application/json`.
  Without the header, the API would refuse every command that has a body (API-12). (for WH-P7)
- **WH-37** Every call sends `Accept: application/json`. (no reason found)
- **WH-5** If the path, a header value, the body or the server origin cannot be sent, the call fails before any request with a `TypeError`, not with an `ApiError`.
  Without it, a mistake in our own code would look like a lost connection, and be tried again. (for WH-P3)

### The server entry

Constrained by [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials).

- **WH-6** The server entry sends exactly the cookie header its caller passes, to exactly the origin its caller passes, whatever the environment, a session or the current request holds. (for WH-P1)
- **WH-7** If the origin is not `http` or `https`, or carries user information, a path, a query or a fragment, the server entry refuses it and sends nothing.
  Without it, an origin such as `http://api.test@other.test` would send the cookie to `other.test`. (for WH-P1)
- **WH-8** The browser entry sets no cookie header and lets the browser send credentials only to its own origin. (for WH-P1)

### What an answer means

- **WH-10** A call resolves only when the HTTP status is the one the caller expects, 200 unless it says otherwise, and the caller's schema accepts the decoded body.
  It resolves to what that schema gives. (for WH-P3)
- **WH-11** If the status is the expected one but the body is not JSON or the schema rejects it, the call fails with `malformed_response` and that status. (for WH-P3)
- **WH-12** If the status is another `2xx`, the call fails with `unexpected_status` and that status. (for WH-P3)
- **WH-13** A refusal is reported with its status, code and other validated fields only when the caller's problem schema accepts the body, whose `status` is the HTTP status.
  Otherwise the call fails with `invalid_problem` and the HTTP status.
  Without it, a stranger's error page could pass for the API's answer. (for WH-P3)
- **WH-26** `problemSchema` accepts the [API's error body](../../../apps/api/REQUIREMENTS.md) (API-41, API-42) by its `status`, from 400 to 599, and its `code`, keeps only those two, and ignores any other field.
  Without the last, a field that the API adds would hide from an open page why it was refused. (for WH-P3, WH-P7)
- **WH-23** `isOwnerRefusal` says yes to a failure with the status `401`, or `409` with the code `web_owner_changed`, and to nothing else. (for WH-P2)

### Failures and another try

- **WH-16** If reading the body fails after the headers arrived, the failure carries that HTTP status.
  Without it, a page whose session has ended could take that for a lost connection, and go on showing what is private. (for WH-P2, WH-P3)
- **WH-17** If the connection fails before any response, the call fails with `transport` and the status 0. (for WH-P3)
- **WH-27** A failure is transient, so that the same read may succeed on another try, only when it is an `ApiError` of one of two kinds: the connection was lost or the deadline passed, and the server had not already answered with a `4xx`; or the status is a `5xx` and the code is not `invalid_problem`. (for WH-P4)
- **WH-28** `retryTransientOnce` is the rule for reads alone: given how often a read has failed and its latest failure, it says yes only after the first failure, and only when that one is transient. (for WH-P4)

### Deadline and giving up

- **WH-14** Every call has a deadline that covers the headers and the whole body.
  When it passes, the request and the body are aborted and the call fails with `timeout`. (for WH-P5)
- **WH-15** When the caller's signal aborts during a call, the request and the body are aborted, and the call rejects with the caller's reason.
  Without that reason, a screen would report a failure for something that was given up on purpose. (for WH-P5)
- **WH-32** If the caller's signal has already aborted, nothing is sent, and the call rejects with the caller's reason.
  Without it, a command could still go out after its session had ended. (for WH-P5)

### An event stream

A browser reconnects a dropped `EventSource` itself. It gives up for good when the server answers with anything but a stream, and does not say what the server answered.

- **WH-29** `keepStreamOpen` opens one connection, hands it to the caller for its listeners, and does nothing while the browser reconnects it by itself.
  Without the last, one page would hold two streams. (for WH-P6)
- **WH-34** A stream names the owner tag in its address, as `owner` beside the path's own parameters, because an `EventSource` sends no header. (for WH-P2)
- **WH-30** When the browser gives a connection up, the caller's read of the same resource runs first, and a new connection is opened only after that read has settled, whatever its result.
  Without the read, the caller would not learn that it is refused, and would ask for good instead of leaving (WH-31). (for WH-P6)
- **WH-35** The wait before a new connection doubles with each connection given up in a row, up to its limit, and half of it is random.
  Once the server has accepted a stream, it starts again from the first wait. (for WH-P6)
- **WH-36** While the page is hidden or the browser is offline, a connection that was given up is not opened again; one that is due opens as soon as neither holds. (for WH-P6)
- **WH-31** When the caller's signal aborts, the connection is closed and none is opened again.
  A caller aborts when it leaves, when its session ends, and when its read is refused. (for WH-P6)
- **WH-38** If the caller's signal had already aborted at the start, no connection is opened. (not built)
  Without it, a stream would stay open that nobody can close. (for WH-P6)

### Public surface

- **WH-24** `@offscreen/web-http` exports at runtime exactly `ApiError`, `isOwnerRefusal`, `keepStreamOpen`, `problemSchema`, `requestJson`, `retryTransientOnce` and `WRITE_DEADLINE_MS`, and `@offscreen/web-http/server` exactly `ApiError` and `requestJson`. (for WH-P7)

## Services

None: a web package has no server-side services; its parts are the [files](#files).

## Files

Paths are relative to `src/` ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)).

| Folder    | Holds                                               | May import from |
| --------- | --------------------------------------------------- | --------------- |
| `./`      | The browser entry, the client and the plain modules | none            |
| `server/` | The server-only entry                               | `./`            |

| File              | Its job                                                                                                                                                                                   | Must not hold                                                                                                |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `index.ts`        | The browser entry: exports exactly the root names (WH-24)                                                                                                                                 | Anything but exports; a server-only module                                                                   |
| `json-client.ts`  | The one request: what it sends, its deadline and its end, the bounded body, and the failure of a call that stopped (WH-2 to WH-4, WH-6, WH-8, WH-14 to WH-19, WH-22, WH-32, WH-33, WH-37) | React, a query client or a domain package; what may be sent (`input.ts`); what an answer means (`answer.ts`) |
| `answer.ts`       | What an answer that arrived whole means: the accepted body, or the error it is reported as (WH-10 to WH-13)                                                                               | Reading the response or the deadline (`json-client.ts`)                                                      |
| `api-error.ts`    | The error of a failed call, and which failures are owner refusals, transient or worth one more try (WH-20, WH-23, WH-27, WH-28)                                                           | Which code a failure gets (`answer.ts`, `json-client.ts`)                                                    |
| `input.ts`        | Which path, server origin and header value may be sent, and the `TypeError` for what may not (WH-1, WH-5, WH-7)                                                                           | Which headers a call carries (`json-client.ts`)                                                              |
| `event-stream.ts` | One event stream kept open: the connection, when a given-up one is opened again and when no more (WH-29 to WH-31, WH-34 to WH-36, WH-38)                                                  | What an event means or what is read again (the calling package)                                              |
| `wire.ts`         | `problemSchema`, the one schema of the API's error body (WH-26)                                                                                                                           | The check that its status is the HTTP status (`answer.ts`)                                                   |
| `server/index.ts` | The `server` entry, `server-only`: exports exactly the server names (WH-6, WH-21, WH-24)                                                                                                  | A request of its own (`json-client.ts`)                                                                      |

## Owned data

None: the package stores nothing; an answer belongs to its caller.

## Invariants

- **WH-18** One call sends at most one request, whatever the answer. (for WH-P4)
- **WH-33** A redirect is never followed: the call fails with `transport`.
  Without it, an answer could pass the mark of the session on to another address, or make a command go out a second time. (for WH-P1, WH-P4)
- **WH-19** Every request forbids any HTTP cache to store it.
  The API's answers forbid the same; an answer that comes from something in between may not. (for WH-P1)
- **WH-20** An error exposes only its status, its code and the validated fields of the refusal.
  Its message never holds a response body, a URL, a path, a cookie, an owner tag or a token. (for WH-P1)
- **WH-21** Browser code cannot import the server entry, and nothing that the browser entry imports needs a server-only module. (inspection)
  Without it, a screen could use the operation that sends a call to any address its caller names. (for WH-P1)

## Bounds

- **WH-22** **Limit:** if a response body is larger than the response size limit, reading stops, nothing of it is decoded, and the call fails with `response_too_large` and the status. (for WH-P5)

| Policy value                       | Value                                                         | Serves |
| ---------------------------------- | ------------------------------------------------------------- | ------ |
| `GET_DEADLINE_MS`                  | 10 s, in [`json-client.ts`](src/json-client.ts)               | WH-14  |
| `WRITE_DEADLINE_MS`                | 15 s, in [`json-client.ts`](src/json-client.ts)               | WH-14  |
| `RESPONSE_LIMIT_BYTES`             | 4 MiB, in [`json-client.ts`](src/json-client.ts)              | WH-22  |
| `FIRST_WAIT_MS`, `LONGEST_WAIT_MS` | From 2 s to 60 s, in [`event-stream.ts`](src/event-stream.ts) | WH-35  |

## Best effort

None: a call answers its caller, and a stream carries only hints; what a lost hint would have said comes from the caller's read.

## Concerns

| Concern                   | Answer                                                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------- |
| Authorization             | None: the API decides; WH-2 and WH-34 give it the mark by which it refuses an old page.      |
| Untrusted input           | WH-1, WH-5, WH-7, WH-10 to WH-13, WH-22, WH-26, WH-33                                        |
| Secrets and personal data | WH-6 to WH-8, WH-19 to WH-21, WH-33                                                          |
| Concurrent calls          | None: calls share no state; keeping two of them apart is the caller's query client.          |
| Repetition and retry      | WH-18, WH-27, WH-28, WH-35                                                                   |
| A dependency fails        | WH-11 to WH-14, WH-16, WH-17, WH-30                                                          |
| Atomicity                 | None: nothing is written here.                                                               |
| Retention and erasure     | None: nothing is stored here.                                                                |
| Telemetry                 | None: the package records nothing; WH-20 holds for what its caller could report.             |
| Paid or external calls    | WH-18: a command that spends money goes out once; the package calls nothing but our own API. |

## Not required

- Repeating a read, holding answers and joining equal reads: the session scope's query client ([authn-web](../authn/REQUIREMENTS.md), AW-20, AW-35).
- Finding out what became of a command without a known outcome: the calling package.
- The trace that joins a page and its calls to the API: the host's instrumentation adds it on the server, and no browser request carries one ([Web](../../../apps/web/REQUIREMENTS.md), WEB-41, WEB-55).
- Counting and logging calls: [Web](../../../apps/web/REQUIREMENTS.md) (WEB-40, WEB-51).
- Starting a sign-in and signing out, which go through the sign-in library's own client ([authn-web](../authn/REQUIREMENTS.md)).
- Methods other than `GET`, `POST` and `PUT`, and bodies that are read as they arrive: no consumer needs them.

## Open questions

### Defects to fix

- **Defect:** `keepStreamOpen` opens a connection, and never closes it, when its caller had already left before the start. None of its callers can do that today. Decides: the tech lead, how. Waits: WH-38.
- **Defect:** the number of the request in an API refusal is dropped, so a page cannot show it on an unexpected failure, as [the rule on web data](../../../.agents/rules/web-data.md) asks, and a person has nothing to quote that finds the line in the API's log. Decides: the tech lead, how. Waits: WH-26 ([#364](https://github.com/DenisSkulovic/offscreen-rpg/issues/364)).
- **Defect:** the browser refuses an answer that holds a field it does not know, so a page left open over two releases can show an error on a story that is all right. Target: an unknown field is ignored, while tests still notice one that no schema declares; and a page that meets an answer it cannot use after a release asks to reload and keeps what the person has written. The second needs a way to know that there was a release. Decides: the tech lead, how, with API-61 and API-P11 of the [API](../../../apps/api/REQUIREMENTS.md) ([#352](https://github.com/DenisSkulovic/offscreen-rpg/issues/352)).

### Questions for the owner

No question was found: nothing open here is felt by a person.

### For the tech lead to find out

- **Needs clarification:** who needs `X-Offscreen-Quote`? No caller supplies a quote token as a header and nothing in the API reads one. Decides: the tech lead. Waits: WH-3.
- **Needs clarification:** what goes wrong without `Accept: application/json`? Nothing in the API was found that reads it, and it answers in JSON anyway. Recommended: leave it out when this file is next changed. Decides: the tech lead. Waits: WH-37.
