# packages/web/authn requirements

- **ID prefix:** `AW`
- **Kind:** web package
- **Owns:** the sign-in page, signing out, the account page with a person's own settings, and the owner scope, which keeps everything private in the browser within the one session its page was opened under and sets the policy of reads and commands.
- **Does not own:** sessions, the exchange with GitHub and stored settings ([Authn](../../platform/authn/REQUIREMENTS.md)), who is let into a page and the header ([Web](../../../apps/web/REQUIREMENTS.md)), what a setting looks like ([design system](../design-system/REQUIREMENTS.md)), which failure is an owner refusal ([web-http](../http/REQUIREMENTS.md)), text typed before signing in ([stories-web](../stories/REQUIREMENTS.md)).

## Purpose

Let a visitor sign in and out honestly, show people their account, and see to it that no page shows, keeps or sends anything private under another session than its own ([authentication](../../../docs/system/identity-and-access.md#authentication)).
Consumers: the Web application (the pages and the scope around them), and every web package with private data, which runs inside the scope and tests with its policy.

## Promises

- **AW-P1** **Signing in leads where the visitor was going.** There is one way in, GitHub, and after it comes the page they were heading for, never one of another site. When it fails or is given up, they are back on the sign-in page, which still knows where they were going, and can try again. That it does not yet tell them what went wrong is a defect.
  For: [signing in](../../../docs/product/experience/first-contact.md#signing-in), [Web](../../../apps/web/REQUIREMENTS.md) (WEB-15, WEB-57, WEB-58).
- **AW-P2** **Signed out only when it is so.** The page says that somebody is signed out only after the server has confirmed it. Otherwise it says that they may still be signed in. The page they signed out from shows nothing private when the browser's Back button returns to it.
  For: [authentication](../../../docs/system/identity-and-access.md#authentication), [Authn](../../platform/authn/REQUIREMENTS.md) (AN-P4).
- **AW-P3** **A page belongs to one session.** What it shows and sends are those of the session it was opened under. Once it learns that this session is over or another has begun, everything private disappears. These pages store nothing in the browser themselves, and never touch what keeps a person signed in. Two defects remain: a page learns of the change only when it next asks the server, and signing out from an old page can end a newer session.
  For: [a browser never acts under another session, and the session credential](../../../docs/system/identity-and-access.md#authentication), [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story), [server code and secrets stay on the server](../../../docs/system/security-boundaries.md#secrets-and-credentials), [Library screens](../library/REQUIREMENTS.md) (LW-20).
- **AW-P4** **A change is sent once, and what became of it is told truly.** Nothing that a person sent is sent again by itself, also not when the connection returns. When a page ends before the outcome of a change is known, it says so. It still says it too seldom and too often, which is a defect.
  For: [unknown outcomes](../../../docs/system/durability-and-recovery.md#required-behavior), [operator changes](../admin/REQUIREMENTS.md) (ADW-28), [membership](../billing/REQUIREMENTS.md) (BLW-25).
- **AW-P5** **One page for one's own account.** A person sees who they are signed in as, and finds their membership and signing out there. How text looks, motion, sound and images are also set there, once for everywhere; that part is not built yet.
  For: [getting around](../../../docs/product/experience/getting-around.md#required-behavior), [personal settings](../../../docs/product/experience/settings.md#personal-settings).
- **AW-P6** **Everybody can use these pages.** They work with a keyboard and with a screen reader, which also hears what is going on.
  For: [accessibility](../../../docs/product/policies/accessibility.md#required-behavior), [settings](../../../docs/product/experience/settings.md#accessibility).
- **AW-P7** **Every screen reads by the same rules.** Unless a screen states an exception, coming back to something within half a minute does not load it again, and a passing fault is tried once more before a person sees a failure. A failure in one part of a page leaves the rest alone. The tests of the other screens run by the same rules.
  For: [policy lives on the client](../../../.agents/rules/web-data.md#policy-lives-on-the-client), [Library screens](../library/REQUIREMENTS.md), [Stories screens](../stories/REQUIREMENTS.md), [Story Play screens](../story-play/REQUIREMENTS.md).

## Interface

### Offers

| Name                                  | Kind      | Statements                                            |
| ------------------------------------- | --------- | ----------------------------------------------------- |
| `SignInScreen`                        | screen    | AW-1 to AW-4, AW-14, AW-30, AW-32, AW-33              |
| `AccountScreen`                       | screen    | AW-6 to AW-14, AW-29, AW-32                           |
| `OwnerScope`                          | component | AW-15 to AW-21, AW-26, AW-31, AW-34, AW-35            |
| `PageIdentity`                        | component | AW-16, AW-37                                          |
| `readSignInAddress`                   | function  | AW-4, AW-5: what the address of the sign-in page says |
| `returnDestination`                   | function  | AW-5: the accepted destination, or `undefined`        |
| `scopedQueryClient`, from `./testing` | function  | AW-28                                                 |

### Errors

| Error                       | Means                                       | What changed                         | Statements |
| --------------------------- | ------------------------------------------- | ------------------------------------ | ---------- |
| `Error` from `PageIdentity` | The page is not inside an owner scope       | Nothing; the page is not shown       | AW-37      |
| An aborted `meta.scope`     | The scope ended while a command was running | Unknown: the command may have worked | AW-19      |

### Configuration

None: the package reads no setting; the sign-in library is asked on the page's own origin.

## Required behavior

### Signing in

Constrained by [signing in](../../../docs/product/experience/first-contact.md#signing-in).

- **AW-1** The sign-in screen offers GitHub as the only way to sign in.
  Another way would be refused by [Authn](../../platform/authn/REQUIREMENTS.md) (AN-6). (for AW-P1)
- **AW-2** While a sign-in is pending, the control shows and announces it, and a further press starts no second one.
  Without the last, the first could fail: the browser remembers only the newest sign-in. (for AW-P1, AW-P6)
- **AW-3** If a sign-in cannot start, the screen stays, says so in an alert and lets the visitor try again. (for AW-P1)
- **AW-4** When a sign-in fails at GitHub or is given up there, the visitor comes back to the sign-in page with `error=signin`, and the page says in an alert that signing in was not completed `(not built)`. (for AW-P1)
- **AW-33** When a sign-in fails or is given up, the sign-in page keeps the destination, so that a further attempt still leads there. (for AW-P1)
- **AW-5** A sign-in returns to a given destination only when that is a path on Web's own origin in every decoding: one leading `/`, no second `/` or `\` after it, no scheme, no dot segment, no control character.
  Any other value, several or none lead home.
  Without it, a sign-in could end on a stranger's page. (for AW-P1)
- **AW-30** When a sign-in comes back because the account is closed, the sign-in page says that the account is closed, not only that signing in failed ([Authn](../../platform/authn/REQUIREMENTS.md), AN-96). (not built) (for AW-P1)

### Signing out

Constrained by [authentication](../../../docs/system/identity-and-access.md#authentication).

- **AW-6** Once the server has confirmed that the session is revoked, and not before, the browser leaves for the sign-in page with a full document load, also when the person has gone to another page of the application meanwhile.
  Without the full load, private data would stay in the memory of the page. (for AW-P2)
- **AW-7** If a sign-out is refused, fails or gets no answer, the page stays, says in an alert that it could not be confirmed, and offers it again. (for AW-P2)
- **AW-8** While a sign-out is pending, the control shows and announces it, and a further press sends nothing. (for AW-P4, AW-P6)
- **AW-29** A sign-out carries the owner tag of the page it was pressed on. (not built)
  Without it, an old page ends the session of whoever has signed in since ([Authn](../../platform/authn/REQUIREMENTS.md), AN-94). (for AW-P3)

### Coming back with the Back button

- **AW-32** When the browser's Back button returns to the page that was left to sign in at GitHub, or to the one a sign-out left, as it was, that page reloads.
  Without it, the sign-in button would stay busy for good, and private content would show again after a sign-out. (for AW-P1, AW-P2)

### The account page

Constrained by [getting around](../../../docs/product/experience/getting-around.md#required-behavior) and [personal settings](../../../docs/product/experience/settings.md#personal-settings).

- **AW-9** The account screen shows the person's name, in the direction of its own script, and email address, with the sign-out control and a link to their membership. (for AW-P5)
- **AW-10** The account screen lets a person set color scheme, with System as the default, text size, contrast, reduced motion, sound and no-art, and shows the value of each that the account holds. (not built) (for AW-P5)
- **AW-11** Before a changed setting is saved, the screen shows what it changes. (not built) (for AW-P5)
- **AW-12** A changed setting is shown as saved only after the server confirms it; a refusal is shown as not saved, an unknown outcome as not confirmed. (not built) (for AW-P4, AW-P5)
- **AW-13** After a confirmed save, the current page shows the new settings without a reload by hand. (not built) (for AW-P5)
- **AW-14** Every control of the sign-in and the account screen works by keyboard and screen reader, with visible focus. (for AW-P6)

### The owner scope

Constrained by [authentication](../../../docs/system/identity-and-access.md#authentication) and [one person's data](../../../.agents/rules/web-data.md#one-persons-data). A session is known here by its owner tag, so the same person signing in again is another session.

- **AW-15** Everything read for one session goes into one query cache, shared by the pages of that session and by no other. (for AW-P3, AW-P7)
- **AW-34** When a scope ends, it removes every private view, clears its cache, cancels its reads and drops what they still bring. (for AW-P3)
- **AW-19** Every command under the scope, sign-out included, receives a signal that is aborted when the scope ends.
  Without it, a command of several steps would go on for a session that is over. (for AW-P3)
- **AW-16** When a page is rendered for another session than its scope's, it shows nothing private, and the scope ends and reloads the document once.
  Without the reload, the person would have to press the button for it themselves ([open](#for-the-tech-lead-to-find-out)). (for AW-P3)
- **AW-17** When any read or command under the scope, sign-out included, is refused with `401`, or with `409` `web_owner_changed`, the scope ends and shows one notice that asks the person to reload.
  It does not reload by itself: a server that keeps refusing would make the page reload without end. (for AW-P3)
- **AW-31** When a sign-out or a new sign-in in another tab ends the session of an open page, that page stops showing anything private and asks for a reload, without waiting until it next asks the server. (not built)
  Without it, the account page of another tab still shows a name and an email address after signing out. (for AW-P3)
- **AW-37** `PageIdentity`, which wraps every private page ([rule](../../../.agents/rules/stack-web.md)), shows it only to its own session; if it stands outside an owner scope, it throws, and the page is not shown.
  Without it, a private page would be shown that nothing protects. (for AW-P3)
- **AW-18** The notice of an ended scope is a page of its own, with one `main` and one `h1`, and takes the focus when it is shown.
  Without the focus, a person who does not see the screen would not learn where the page went. (for AW-P6)
- **AW-26** The notice of an ended scope says that the last change may or may not have taken effect exactly when the outcome of a command is not known: it is still running, got no answer, or was recorded as unknown by a feature; not when the server refused it. (not built) (for AW-P4)

### The policy of reads and commands

- **AW-20** Unless a feature states an exception, a read counts as fresh for 30 seconds, and is tried once more only after a transient failure ([web-http](../http/REQUIREMENTS.md), WH-28). (for AW-P7)
- **AW-35** A command is sent at once or fails: it is never retried, not held back while the browser is offline, and not sent when the connection returns.
  Without it, a change that the person has given up could take effect later. (for AW-P4)
- **AW-21** Any failure but those of AW-17 is left to the screen that asked; the scope and its cache go on. (for AW-P7)

### Public surface

- **AW-27** `@offscreen/authn-web` exports at runtime exactly `AccountScreen`, `OwnerScope`, `PageIdentity`, `SignInScreen`, `readSignInAddress` and `returnDestination`, and `@offscreen/authn-web/testing` exactly `scopedQueryClient`. (for AW-P7)
- **AW-28** `scopedQueryClient` gives a test a query client with the policy of AW-20 and AW-35 and the signal of AW-19, or the test's own signal; only the wait before a retry is shorter. (for AW-P7)

## Services

None: a web package has no server-side services; its parts are the [files](#files).

## Files

Paths are relative to `src/` ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)).

| Folder        | Holds                                                              | May import from           |
| ------------- | ------------------------------------------------------------------ | ------------------------- |
| `screens/`    | What the sign-in and account pages mount                           | `./`, `components/`       |
| `components/` | The sign-in and sign-out controls and the owner scope              | `./`, `hooks/`            |
| `hooks/`      | The sign-in and sign-out commands, and a page's place in the scope | `./`                      |
| `testing/`    | What only the tests of other packages use                          | `./`                      |
| `./`          | The public entry, the vendor client and the plain modules          | `components/`, `screens/` |

| File                             | Its job                                                                                                                                   | Must not hold                                                                                                     |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `index.ts`                       | The root entry: exports exactly the names of AW-27                                                                                        | Anything but exports                                                                                              |
| `address.ts`                     | The only reader and writer of what the sign-in page's address says, and of the address a failed sign-in comes back to (AW-4, AW-5, AW-33) | The rule for an acceptable destination (`return-destination.ts`)                                                  |
| `auth-client.ts`                 | The one Better Auth browser client, on Web's own `/api/auth` (AW-1, AW-6)                                                                 | What a sign-in or sign-out does with its answer (`hooks/use-sign-in.ts`, `hooks/use-sign-out.ts`)                 |
| `return-destination.ts`          | Which destination is a path on Web's own origin in every decoding (AW-5)                                                                  | Where a visitor goes without one (`address.ts`)                                                                   |
| `scope-defaults.ts`              | The policy of reads and commands, and the one type of what a command receives (AW-19, AW-20, AW-35)                                       | A feature's exception (the feature's `queries.ts`); which failure is transient (`@offscreen/web-http`)            |
| `components/owner-scope.tsx`     | The owner scope: its one cache, how it ends, what it aborts, its notice (AW-15 to AW-19, AW-21, AW-26, AW-31, AW-34)                      | Which failure is an owner refusal (`@offscreen/web-http`); the policy of reads and commands (`scope-defaults.ts`) |
| `components/page-identity.tsx`   | A page's content, shown only under the scope of the session it was rendered for (AW-16)                                                   | When another session ends the scope (`hooks/use-page-scope.ts`)                                                   |
| `components/sign-in-button.tsx`  | The sign-in control and its wording, on the design system's ActionButton (AW-1 to AW-3, AW-14)                                            | The request and its guard (`hooks/use-sign-in.ts`)                                                                |
| `components/sign-out-button.tsx` | The sign-out control and its wording, on the design system's ActionButton (AW-7, AW-8, AW-14)                                             | The request and leaving the page (`hooks/use-sign-out.ts`)                                                        |
| `hooks/use-page-scope.ts`        | The context of the current scope, and whether a page belongs to it (AW-16, AW-37)                                                         | What ending the scope does (`components/owner-scope.tsx`)                                                         |
| `hooks/use-sign-in.ts`           | One sign-in at a time, outside the owner scope and so without a query client (AW-1 to AW-4, AW-32, AW-33)                                 | Reading the address (`address.ts`)                                                                                |
| `hooks/use-sign-out.ts`          | The sign-out command: one at a time, and leaving only once it is confirmed (AW-6 to AW-8, AW-29, AW-32)                                   | Clearing the scope's cache: the new document does it (`components/owner-scope.tsx` when a scope ends)             |
| `screens/account-screen.tsx`     | The account page: name, email, membership link and the sign-out control (AW-9)                                                            | The sign-out request (`hooks/use-sign-out.ts`)                                                                    |
| `screens/sign-in-screen.tsx`     | The sign-in page: the failure notice, the control and the way home (AW-1, AW-4, AW-14)                                                    | Reading the address for the notice (`address.ts`)                                                                 |
| `testing/index.ts`               | The `./testing` entry: the query client of a feature package's tests (AW-27, AW-28)                                                       | A policy of its own (`scope-defaults.ts`)                                                                         |

## Owned data

None: nothing is stored; the scope's cache lives in the memory of one document and ends with it.

## Invariants

- **AW-23** This package writes nothing to the storage of the browser. (for AW-P3)
- **AW-24** Browser code imports only the browser-safe schemas of [Authn](../../platform/authn/REQUIREMENTS.md) and no server module, and never reads, renders or sends the session credential itself. (inspection) (for AW-P3)
- **AW-25** Pages, titles, links, notices and controls are parts of the design system in their own variants and sizes, without local restyling. (inspection)
  Without it, the focus, contrast and touch size that those parts keep would not be certain here. (for AW-P6)

## Bounds

None: how many reads and commands run is decided by the screens; the time and the size of each are bounded by [web-http](../http/REQUIREMENTS.md) (WH-14, WH-22), except [signing in and out](#for-the-tech-lead-to-find-out).

## Best effort

None: every command reports what became of it, and the scope's end does not depend on an answer.

## Concerns

| Concern                   | Answer                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------- |
| Authorization             | None: Web and the API decide who may see a page; AW-16, AW-17 and AW-37 only keep sessions apart. |
| Untrusted input           | AW-4, AW-5: the address of the sign-in page.                                                      |
| Secrets and personal data | AW-9, AW-15, AW-23, AW-24, AW-31, AW-34                                                           |
| Concurrent calls          | AW-2, AW-8, AW-17                                                                                 |
| Repetition and retry      | AW-20, AW-35                                                                                      |
| A dependency fails        | AW-3, AW-4, AW-7, AW-21; no answer at all is an [open question](#for-the-tech-lead-to-find-out).  |
| Atomicity                 | None: nothing is stored here.                                                                     |
| Retention and erasure     | AW-6, AW-23, AW-34                                                                                |
| Telemetry                 | None: the package records nothing; errors in the browser are reported by Web (WEB-51).            |
| Paid or external calls    | AW-2, AW-35: the browser itself goes to GitHub, and a command that spends money is sent once.     |

## Not required

- Accounts with a password, a form to create one, and its recovery ([first contact](../../../docs/product/experience/first-contact.md#not-required)).
- Deleting an account or asking for one's data here: people authorized for it handle such a request ([requests about personal data](../../../docs/product/policies/privacy-and-data.md#requests-about-personal-data)).
- Refusing requests that another website sends in a person's name: [Authn](../../platform/authn/REQUIREMENTS.md) (AN-30).
- Storing and checking settings, and showing them from the first paint: [Authn](../../platform/authn/REQUIREMENTS.md) (AN-54 to AN-56, AN-70) and [Web](../../../apps/web/REQUIREMENTS.md) (WEB-50).
- The adjustments of a single story: the story screen ([a story's adjustments](../../../docs/product/experience/settings.md#a-storys-adjustments)).

## Open questions

### Defects to fix

Here a page above this set says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** whoever comes back from a failed or given-up sign-in is not told that it failed. The sign-in library adds an `error` of its own to the address, and the page then finds two and shows none. Decides: the tech lead, how. Waits: AW-P1, AW-4.
- **Defect:** signing out from an old page ends the session of whoever has signed in since ([Authn](../../platform/authn/REQUIREMENTS.md#defects-to-fix)). Decides: the tech lead, how. Waits: AW-P3, AW-29.
- **Defect:** when a session changes underneath an open page, that page goes on showing what is private until it next asks the server; the account page never asks by itself. The [system](../../../docs/system/identity-and-access.md#authentication) says that it stops. Recommended: pages of one browser tell each other that a session has ended or begun. Decides: the tech lead, how. Waits: AW-P3, AW-31.
- **Defect:** when a page ends right after a change was refused, the notice says that the change may have taken effect, which is wrong. After a change that got no answer, also one that another package's screen has recorded as unknown, it says nothing, although the outcome is [unknown](../../../docs/system/durability-and-recovery.md#required-behavior). Decides: the tech lead, how. Waits: AW-P4, AW-26.

### Questions for the owner

No question was found: what is open here is settled by the pages above, or is technical.

### For the tech lead to find out

- **Not built yet:** choosing how text looks, motion, sound and images, which waits for a place to store that choice ([Authn](../../platform/authn/REQUIREMENTS.md#for-the-tech-lead-to-find-out)), and telling a person that their account is closed, which waits for the closing of accounts. Decides: the tech lead, when and how. Waits: AW-P5, AW-10 to AW-13, AW-30.
- **Not built yet:** text that a visitor typed before signing in is [still there](../../../docs/product/experience/first-contact.md#signing-in) when signing in fails. Today nothing can be typed before it. Keeping it belongs to the screen that will hold the text ([stories-web](../stories/REQUIREMENTS.md), STW-37). Decides: the tech lead, when and how. Waits: AW-P1.
- **Needs clarification:** can the Back button still bring back something private from an older page of the same visit? Only the document that was left by the sign-out reloads (AW-32); one that the browser had put aside before it has no such listener. This is a hypothesis: it was read and not tried in a browser. Recommended: try it, and let every document of a session listen from the start. Decides: the tech lead. Waits: AW-P2, AW-32.
- **Needs clarification:** how long may a sign-in or a sign-out wait for our server? Both go through the sign-in library's own client, without the deadline that every other call has (WH-14), so the control stays pending until the browser itself gives up. Recommended: the 15 seconds of any other command, after which AW-3 and AW-7 hold. Decides: the tech lead. Waits: AW-3, AW-7.
- **Needs clarification:** may a page reload by itself? The [system](../../../docs/system/identity-and-access.md#authentication) says that a page whose session changed asks for a reload; a page that is just being opened under another session does it itself, once (AW-16). Nothing is lost by it. Recommended: the system page allows that case. Decides: the tech lead. Waits: AW-16.
