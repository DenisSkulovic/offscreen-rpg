# Web interface | design system, styling, forms, accessibility, wording, performance

**Owns:** how a web screen is styled, built from the design system, operated, read and worded, and what it may cost the reader's device. **Does not own:** what a screen shows ([project page](../../project/PROJECT.md#what-to-load) and the product pages), art direction ([visual language](../../project/PROJECT.md#stacks)), what each shared part guarantees ([design system requirements](../../project/PROJECT.md#stacks)), or component code ([stack web](stack-web.md#components)).

## Using the design system

- **(B)** A control (`button`, `input`, `textarea`, `select`, `label`, a dialog, a menu) comes from the `design-system` package, never from raw HTML in a feature. Links, headings inside content, paragraphs, lists and tables stay plain HTML.
- **(B)** A look that repeats has one component: the page frame, the page title, a text link, a link that looks like a button, loading, a failed read, a local time. If the shared part is missing, add it there first. A wrapper that adds nothing is still refused: no `Text`, `Heading`, `Stack` or `Box`.
- **(B)** From outside, `className` places a component: width, margin, grid position. Color, type, padding, height and border come from a variant. If no variant fits, add one.
- **(B)** An action is a button; a change of address is a link. A link is never a `Button` rendered as `a`: that tells a screen reader it is a button.
- **(D)** Inside the design system: variants are named unions through `class-variance-authority`; props extend the element's or primitive's props and are passed on; every part has a `data-slot`; states are styled through `data-*` and `aria-*`; the element is replaced through `render`.

## Styling

- **(B)** One system: Tailwind with the semantic tokens of `design-system/src/styles/theme.css`. No raw palette colors, no second component library, no CSS-in-JS, no theme per feature, no client theme manager: a person's settings arrive as root attributes in the server HTML. Scene-local expression follows the [visual language](../../project/PROJECT.md#stacks) and never reaches status, focus or portalled controls.
- **(D)** Arbitrary values in brackets only for grid templates and viewport sizes; never for color, type, spacing, radius or layers. Features set no `z-index`.
- **(D)** A class string used twice becomes a component. No `@apply` except for markup we do not write.
- **(D)** Mobile first, `rem` and flexible widths. A page works at 320 px and at 200% zoom. A component used at several widths uses container queries, a page uses breakpoints.
- **(D)** Use logical sides (`ps-`, `ms-`, `text-start`) around text that may be written right to left.
- **(D)** The host's `globals.css` imports Tailwind with `source(none)` and names each source folder with `@source`.

## Forms

| Form                                                   | Tool                                                                  |
| ------------------------------------------------------ | --------------------------------------------------------------------- |
| One to three fields                                    | `useState`, one schema check on submit, `useMutation`                 |
| Dependent fields, field lists, unsaved-change tracking | React Hook Form with the Zod resolver, reading values with `useWatch` |

- **(B)** A real `<form onSubmit>` with `noValidate` and a submit button. Every control sits in a `Field` with a visible label; its help and its error are announced with it.
- **(B)** Submit stays enabled while the form is incomplete. Pressing it shows each problem at its field and focuses the first; from then on errors correct themselves while typing. Disable only while sending, or when the action is impossible, and then say why.
- **(B)** A refusal that names a field appears at that field, any other above the submit button. What the person typed is never cleared after a failure.
- **(D)** Set `name`, `autoComplete` and `inputMode` where they apply. Do not ask again for what was already given.
- **(D)** Long text a person wrote survives a reload where the product promises drafts; until it does, warn before leaving.

## What a screen says

A screen first works, then speaks. Text that explains how our system works, or asks people to do what the page could do itself, is a design fault, not a wording question. Before you add an explanation, ask whether the design can remove the need for it (the owner's own rule).

- **(D)** Prevent a problem before you write about it: a good default, input that is kept, undo, or a check that the page makes itself ([heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/)).
- **(D)** Say only what a person needs now to decide, to act or to understand what they see. Remove what changes neither ([minimalist design](https://www.nngroup.com/articles/aesthetic-minimalist-design/)).
- **(D)** Never explain records, keys, sessions or why repeating is safe. Name the effect, and let the button name the action.
- **(D)** A warning appears only when it is true for this person now, never as "if you just did…".
- **(D)** Success that the page already shows gets no visible message; a screen reader still hears it through `status`. A payment is confirmed in words ([feedback](https://developer.apple.com/design/human-interface-guidelines/feedback)).
- **(B)** Shortening never removes the label or instruction that an input needs ([WCAG 3.3.2](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html)), or a consequence that a person must know before paying or deleting.
- **(D)** Help at a field is one short sentence that most people need ([GOV.UK](https://design-system.service.gov.uk/components/text-input/)).

These bind the interface, not what people write or read in it: nobody shortens their text by them.

## Loading, empty, failure

- **(D)** Use a skeleton the size of the content for a region whose shape is known, a spinner inside a control. A long generation names the step under way and lets the person leave ([response times](https://www.nngroup.com/articles/response-times-3-important-limits/)). Show nothing for the first moment of a wait that is normally short.
- **(B)** A failed read says what could not be shown and offers "Try again". A failed refresh keeps the content and adds a notice.
- **(D)** Feedback appears where it happened: beside the control, or in an `Alert` at the top of the section. No toasts: they vanish, and are missed by magnification and screen readers.
- **(D)** Offer undo where it is possible. Ask for confirmation only before a serious action that cannot be undone ([confirmation](https://www.nngroup.com/articles/confirmation-dialog/)), and name the action on the button ("Freeze account", not "Yes").

## Accessibility

The target is WCAG 2.2 AA.

- **(B)** Each page has exactly one `main` and one `h1` in every state, loading and failure included, with headings in order. Layouts with a header start with a "Skip to content" link. Next announces the new page's title, so add no focus manager.
- **(B)** Everything works from the keyboard with visible focus. Dialogs, menus and other widgets come from the design system, which follows the [ARIA patterns](https://www.w3.org/WAI/ARIA/apg/). A control that is busy because it was pressed keeps focus: use the button's pending state, not `disabled` alone.
- **(B)** `role="status"` and `role="alert"` announce changes. A `status` element is on the page before its message, and its text changes only on a real transition: received, writing, ready; never each token. The shared `Loading` appears together with its label, so it names a wait but does not reliably announce it. An `alert` may be inserted with its text. Permanent text such as "No notes yet" is a plain paragraph.
- **(B)** Text a person or a model wrote carries `dir="auto"`, and its `lang` where the language is known. Long text is set in real paragraphs.
- **(B)** Nothing that arrives moves the reader: add below, or offer a button. Pictures reserve their space. Respect `prefers-reduced-motion`.
- **(D)** Targets are at least 24 px.
- **(D)** Automated checks find about half of the problems. A significant new screen also gets a person's ten-minute pass: keyboard only, a screen reader, high contrast, 400% zoom. Until then report it as NOT RUN.

## Dates, numbers and wording

- **(B)** An instant is shown only through the shared local-time component. Server and browser are in different zones, and formatting in render makes React discard the page it was sent. Format with `Intl` and the interface language, never the default locale; money stays exact and is never converted to a floating-point number.
- **(D)** Sentence case. A button is a verb and its object. An error says what went wrong and what to do, in as few words as that takes, without codes, blame, "please" or "sorry" ([error messages](https://design-system.service.gov.uk/components/error-message/)): "The note could not be loaded." Where money is involved, say that it was started, that nothing was started, or that this is not yet known; never guess.
- **(D)** The interface is in English, without a translation library. Keep it translatable: whole sentences, plurals through one helper, wording in topic files.

## Untrusted content and the browser

- **(B)** Text from people or models is rendered as text, or as Markdown through `document-viewer`, the only Markdown renderer, which shows no raw HTML and loads no remote picture. Never `dangerouslySetInnerHTML`.
- **(B)** A redirect target passes `returnDestination` or comes from the API. A third-party script needs an owner decision.
- **(B)** What the browser may store:

| Store             | For                                                                                                                                                                                                                                                               | Never                           |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `HttpOnly` cookie | the session                                                                                                                                                                                                                                                       | anything scripts read           |
| `sessionStorage`  | an unresolved paid command, with only the input needed to send it again; text that a person typed and has not used, where the product keeps it ([what a browser keeps](../../project/PROJECT.md#stacks)). Each names its session or account, in its key or inside | published texts, credentials    |
| `localStorage`    | harmless preferences of the device                                                                                                                                                                                                                                | anything private or identifying |

Each key starts with the name of the project, belongs to one module, and is parsed by a schema inside `try`.

- **(D)** We support browsers with the features of [Baseline Widely available](https://web.dev/how-to-use-baseline). Newer features are an enhancement whose absence costs nothing. No polyfills.
- **(D)** Reset a "leaving the page" state on `pageshow`, or reload: the Back button can restore the page as it was. Use `pagehide`, never `unload`, and `beforeunload` only while unsaved changes exist.

## Performance

- **(B)** Less JavaScript first: Server Components, `next/dynamic` for heavy parts that are rarely opened, browser entries published as ES modules so nothing ships twice. Measure the route's size before and after.
- **(D)** A new browser dependency states its compressed size and the native feature or existing package considered instead. Dates and numbers use `Intl`, not a library.
- **(D)** The truth is what readers' browsers report ([web vitals](../../project/PROJECT.md#stacks)). Optimize a measured problem. No virtualized reading lists: they break find-in-page and screen readers.
- **(D)** Fonts through `next/font/local`, pictures as `img` with width and height; Web serves no image optimizer (WEB-64).

## Maintaining the design system

- **(B)** Components are shadcn/ui source we own, on one primitive library, Base UI. Each comes from reviewed registry source with its provenance and local changes recorded as the [origin of its parts](../../project/PROJECT.md#stacks); nothing overwrites them unattended. Export by name from one entry; keep static parts usable in Server Components.
- **(D)** New families need real reuse or a control whose interaction is hard to get right ([public contract](../../project/PROJECT.md#stacks)).
- **(D)** Every component has a Storybook case for each state that shows the real state, with synthetic data; the application never serves them. CI runs them in a real browser: accessibility, the `play` interaction, and a screenshot in both schemes. A changed screenshot is reviewed like code.
- **(D)** Do not add `--text-*` tokens: the class merger takes them for colors, so beside a text color one of the two is dropped. A type role is a component.

## References

[Base UI forms](https://base-ui.com/react/handbook/forms) · [Tailwind theme](https://tailwindcss.com/docs/theme) · [Managing duplication](https://tailwindcss.com/docs/styling-with-utility-classes) · [WCAG 2.2](https://www.w3.org/WAI/WCAG22/quickref/) · [Status messages technique](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA22) · [GOV.UK validation pattern](https://design-system.service.gov.uk/patterns/validation/) · [Error message guidelines](https://www.nngroup.com/articles/error-message-guidelines/) · [Back/forward cache](https://web.dev/articles/bfcache).
