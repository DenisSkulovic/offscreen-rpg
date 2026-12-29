# packages/web/design-system requirements

- **ID prefix:** `DS`
- **Kind:** web package
- **Owns:** the colors, corners and fonts by their roles; the light, dark and high-contrast schemes and what each display setting does; the controls and page parts that every screen is built from; and the question before a page is left while something on it would be lost.
- **Does not own:** screens, their wording and behavior (the web feature packages), where a person's settings are kept ([AuthN](../../platform/authn/REQUIREMENTS.md)) and how they reach a page ([Web](../../../apps/web/REQUIREMENTS.md)), the art direction, which is guidance ([visual language](README.md#visual-language)).

## Purpose

One foundation for how the application looks and is operated, so that every screen reads and behaves the same way.
Consumers: `@offscreen/web`, which imports the theme, and the web packages `admin`, `authn`, `billing`, `library`, `stories`, `story-play` and `story-workbench`.

## Promises

- **DS-P1** **Everybody can read it.** Text stands out from what is behind it, grows to the size that a person needs, and is not cut off in a narrow window. Color is never the only sign of anything. The reached item of an open list still shows by color alone. In a narrow window, a very long label can still widen the page or be cut off.
  For: [accessibility](../../../docs/product/policies/accessibility.md#required-behavior), [reading at any width](../../../docs/product/experience/reading-and-choosing.md#accessibility), [the archive](../library/REQUIREMENTS.md) (LW-P7).
- **DS-P2** **Everybody can operate it.** Every control works by keyboard, shows where the keyboard is, is large enough to hit, and tells a screen reader what it is and what state it is in. A few parts do not do all of this yet; the statements marked as not built name them.
  For: [accessibility](../../../docs/product/policies/accessibility.md#required-behavior), [the archive](../library/REQUIREMENTS.md) (LW-P7).
- **DS-P3** **A person's own settings win.** Light or dark colors follow the person's device, unless the person chooses in the application. More contrast and less motion hold when either asks for them. The size of text and whether pictures are shown are the person's too, and no content overrides any of it. Choosing in the application is not possible yet.
  For: [personal settings](../../../docs/product/experience/settings.md#personal-settings), [accessibility is never locked](../../../docs/product/experience/settings.md#invariants), [Web](../../../apps/web/REQUIREMENTS.md) (WEB-50, not built).
- **DS-P4** **Atmosphere changes no control.** Whatever look the content of a page or a part of it brings, the buttons, messages and text there keep their look and their meaning. No content brings a look of its own yet.
  For: [presentation](../../../docs/product/experience/reading-and-choosing.md#presentation), [no artistic exception](../../../docs/product/policies/accessibility.md#invariants).
- **DS-P5** **It says what is going on.** A wait, a failure and a part that broke are said in the place where they happen. A read that failed can be tried again there, and a control that is still at work takes no second press.
  For: [waiting is never a blank screen](../../../docs/product/policies/responsiveness.md#required-behavior), [loading, empty and failure](../../../.agents/rules/web-interface.md#loading-empty-failure), [Web](../../../apps/web/REQUIREMENTS.md) (WEB-51).
- **DS-P6** **Nothing is lost without a question.** When a screen says that something would be lost, whoever closes or reloads the page or follows a link away is asked first. The browser's Back button is not covered. Answering a question with Cancel does nothing.
  For: [forms](../../../.agents/rules/web-interface.md#forms), [New Story](../stories/REQUIREMENTS.md) (STW-52), [Control](../admin/REQUIREMENTS.md) (ADW-23).
- **DS-P7** **Times are the reader's own.** A date or a time is shown in the time zone of the person who reads it. Until the page knows that zone, it names the one it uses.
  For: [dates](../../../.agents/rules/web-interface.md#dates-numbers-and-wording), [Control](../admin/REQUIREMENTS.md) (ADW-10), [membership](../billing/REQUIREMENTS.md) (BLW-2).
- **DS-P8** **One look everywhere.** The same thing looks the same on every page: colors, titles, links, buttons, a wait and a failure.
  For: [a look that repeats has one component](../../../.agents/rules/web-interface.md#using-the-design-system), [WCAG 2.2, consistent identification](https://www.w3.org/TR/WCAG22/#consistent-identification).
- **DS-P9** **A page loads only what it needs.** Cards, notices, page frames and the placeholders of a wait send no program code to the browser, and a page carries only the parts that it uses.
  For: [less JavaScript first](../../../.agents/rules/web-interface.md#performance).
- **DS-P10** **Any screen can be built from it.** Whoever builds a screen gets finished parts, can rely on their names and place them. The parts know nothing of what the application is about, of accounts or of servers, and keep nothing.
  For: [the web family](../../../.agents/rules/architecture-boundaries.md#the-web-family--browser-side-packages), [New Story and the shelf](../stories/REQUIREMENTS.md), [the story screens](../story-play/REQUIREMENTS.md).

## Interface

### Offers

Everything but the last row comes from the entry `.`, as source that the host compiles.
In a row, a name that begins with a dash stands for the family's name and that ending: `-Title` of `Card` would be `CardTitle`.
What each family is, and which pattern it follows, is in the [family table](README.md#public-contract).

| Name                                                                                                                                                                                          | Kind        | Statements                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------- |
| `ActionButton`                                                                                                                                                                                | component   | DS-52                                                      |
| `Alert`, `-Action`, `-Description`, `-Title`                                                                                                                                                  | components  | DS-19, DS-26                                               |
| `AlertDialog`, `-Action`, `-Cancel`, `-Content`, `-Description`, `-Footer`, `-Header`, `-Media`, `-Overlay`, `-Portal`, `-Title`, `-Trigger`                                                  | components  | DS-15, DS-17, DS-21, DS-32                                 |
| `Badge`                                                                                                                                                                                       | component   | DS-26, DS-68                                               |
| `Breadcrumb`, `-Ellipsis`, `-Item`, `-Link`, `-List`, `-Page`, `-Separator`                                                                                                                   | components  | DS-30, DS-60                                               |
| `Button`                                                                                                                                                                                      | component   | DS-25, DS-34, DS-43, DS-44, DS-68                          |
| `ButtonLink`                                                                                                                                                                                  | component   | DS-44, DS-45                                               |
| `Card`, `-Content`, `-Header`                                                                                                                                                                 | components  | DS-19                                                      |
| `Checkbox`                                                                                                                                                                                    | component   | DS-14, DS-33                                               |
| `Collapsible`, `-Content`, `-Trigger`                                                                                                                                                         | components  | DS-20                                                      |
| `Combobox`, `-Collection`, `-Content`, `-Empty`, `-Group`, `-Input`, `-Item`, `-Label`, `-List`, `-Separator`, `-Trigger`, `-Value`                                                           | components  | DS-15, DS-27, DS-31, DS-33, DS-58                          |
| `ComboboxChips`, `ComboboxChip`, `-Input`                                                                                                                                                     | components  | DS-22, DS-27                                               |
| `DefectNotice`                                                                                                                                                                                | component   | DS-55                                                      |
| `Dialog`, `-Close`, `-Content`, `-Description`, `-Footer`, `-Header`, `-Overlay`, `-Portal`, `-Title`, `-Trigger`                                                                             | components  | DS-15, DS-17, DS-21, DS-69                                 |
| `DropdownMenu`, `-CheckboxItem`, `-Content`, `-Group`, `-Item`, `-Label`, `-Portal`, `-RadioGroup`, `-RadioItem`, `-Separator`, `-Shortcut`, `-Sub`, `-SubContent`, `-SubTrigger`, `-Trigger` | components  | DS-15, DS-17, DS-58                                        |
| `Empty`, `-Content`, `-Description`, `-Header`, `-Media`, `-Title`                                                                                                                            | components  | DS-19                                                      |
| `Field`, `-Description`, `-Error`, `-Item`, `-Label`, `-Title`                                                                                                                                | components  | DS-33, DS-62                                               |
| `FirstRead`                                                                                                                                                                                   | component   | DS-54, DS-64                                               |
| `Input`                                                                                                                                                                                       | component   | DS-33                                                      |
| `InputGroup`, `-Addon`, `-Button`, `-Input`, `-Text`, `-Textarea`                                                                                                                             | components  | DS-22                                                      |
| `Loading`                                                                                                                                                                                     | component   | DS-19, DS-49                                               |
| `LocalTime`                                                                                                                                                                                   | component   | DS-50                                                      |
| `NextPage`                                                                                                                                                                                    | component   | DS-53                                                      |
| `Page`                                                                                                                                                                                        | component   | DS-19, DS-46                                               |
| `PageHeader`                                                                                                                                                                                  | component   | DS-47                                                      |
| `Pagination`, `-Content`, `-Ellipsis`, `-Item`, `-Link`, `-Next`, `-Previous`                                                                                                                 | components  | DS-30, DS-60, DS-67                                        |
| `Popover`, `-Content`, `-Description`, `-Header`, `-Title`, `-Trigger`                                                                                                                        | components  | DS-15, DS-17                                               |
| `Progress`, `-Indicator`, `-Label`, `-Track`, `-Value`                                                                                                                                        | components  | DS-28                                                      |
| `RadioGroup`, `-Item`                                                                                                                                                                         | components  | DS-14, DS-33                                               |
| `ReadFailure`                                                                                                                                                                                 | component   | DS-48, DS-70, DS-71                                        |
| `ResizableHandle`, `ResizablePanel`, `ResizablePanelGroup`                                                                                                                                    | components  | DS-58                                                      |
| `ScrollArea`, `ScrollBar`                                                                                                                                                                     | components  | DS-58                                                      |
| `Select`, `-Content`, `-Group`, `-Item`, `-Label`, `-ScrollDownButton`, `-ScrollUpButton`, `-Separator`, `-Trigger`, `-Value`                                                                 | components  | DS-15, DS-31, DS-33, DS-58, DS-68                          |
| `Separator`                                                                                                                                                                                   | component   | DS-34                                                      |
| `Sheet`, `-Close`, `-Content`, `-Description`, `-Footer`, `-Header`, `-Title`, `-Trigger`                                                                                                     | components  | DS-15, DS-17, DS-21                                        |
| `Skeleton`                                                                                                                                                                                    | component   | DS-19, DS-28                                               |
| `Spinner`                                                                                                                                                                                     | component   | DS-27, DS-28                                               |
| `Switch`                                                                                                                                                                                      | component   | DS-14, DS-33                                               |
| `Table`, `-Body`, `-Caption`, `-Cell`, `-Footer`, `-Head`, `-Header`, `-Row`                                                                                                                  | components  | DS-51                                                      |
| `Tabs`, `-Content`, `-List`, `-Trigger`                                                                                                                                                       | components  | DS-20, DS-67, DS-68                                        |
| `TextLink`                                                                                                                                                                                    | component   | DS-45                                                      |
| `Textarea`                                                                                                                                                                                    | component   | DS-33                                                      |
| `Tooltip`, `-Content`, `-Provider`, `-Trigger`                                                                                                                                                | components  | DS-15, DS-17, DS-29                                        |
| `useLeaveWarning`                                                                                                                                                                             | hook        | DS-56                                                      |
| `askBeforeLeaving`                                                                                                                                                                            | function    | DS-56                                                      |
| `./theme.css`                                                                                                                                                                                 | style sheet | DS-1, DS-2, DS-4, DS-6, DS-8, DS-10 to DS-12, DS-14, DS-15 |

The statements of [every part](#every-part) hold for each row that has a component.

### Errors

| Error                                   | Means                                                                    | What changed       | Statements |
| --------------------------------------- | ------------------------------------------------------------------------ | ------------------ | ---------- |
| An error while a Combobox is drawn      | The caller gave no name, or a blank one, to a control that shows no text | Nothing; not drawn | DS-27      |
| `RangeError` while a LocalTime is drawn | The caller gave no valid instant                                         | Nothing; not drawn | DS-50      |

### Configuration

The package reads no environment. The host sets these on the root element; their names and values are in the [README](README.md#display-settings-interface).

| Setting              | Required | Checked by                                  | Statements  |
| -------------------- | -------- | ------------------------------------------- | ----------- |
| Color scheme         | No       | The style sheet: an unknown value is absent | DS-4, DS-8  |
| Contrast             | No       | The style sheet: an unknown value is absent | DS-8, DS-10 |
| Motion               | No       | The style sheet: an unknown value is absent | DS-8, DS-11 |
| Art                  | No       | The style sheet: an unknown value is absent | DS-8, DS-12 |
| The root's text size | No       | The browser                                 | DS-8, DS-9  |

## Required behavior

### Colors and shapes

Constrained by [one styling system](../../../.agents/rules/web-interface.md#styling).
The surfaces are `background`, `card`, `popover`, `primary`, `secondary`, `muted`, `accent`, `destructive`, `success`, `warning` and `info`; each has a role for the text on it.

- **DS-1** The colors of the theme are roles: a surface and the text on it, `border`, `input`, `ring`, `link` and `scrim`, the backdrop of a modal; each is a Tailwind color, such as `bg-card`.
  Beside them are only the ambience colors (DS-15), `transparent`, `current` and `inherit`; Tailwind's own palette, such as `bg-white`, has no effect. (for DS-P3, DS-P8)
- **DS-2** The theme defines the scale of corners and the fonts; spacing, font sizes and breakpoints are Tailwind's default scales, in `rem`.
  No component here uses a color, a corner or a font that is not a theme token, except the system colors of forced-colors mode (DS-14). (for DS-P3, DS-P8)
- **DS-6** In every scheme, contrast is at least 4.5:1 ([SC 1.4.3](https://www.w3.org/TR/WCAG22/#contrast-minimum)) for the text role of each surface on it, and for `foreground`, `muted-foreground` and `link` on `background`, `card` and `popover`; for `input` and `ring` against these three it is at least 3:1 ([SC 1.4.11](https://www.w3.org/TR/WCAG22/#non-text-contrast)).
  `border` is decorative: no control is recognizable only by it. (for DS-P1, DS-P2)

### A person's settings

Constrained by [personal settings](../../../docs/product/experience/settings.md#personal-settings).

- **DS-4** The theme has a light and a dark scheme with the same roles, each setting the browser's `color-scheme`.
  The operating system's `prefers-color-scheme` decides, unless the root names a scheme; then that one applies, with no flash of the other on load.
  Without `color-scheme`, scrollbars and other parts of the browser would stay bright in the dark. (for DS-P3)
- **DS-8** The theme takes a person's settings from the root element: one attribute each for color scheme, contrast, motion and art, and the root font size for the size of text.
  An absent or unknown attribute leaves the decision to the operating system, and art shown. (for DS-P3)
- **DS-9** Where the host sets a text size on the root, all text and every control scale with it: component dimensions are in `rem` or `em`, never in fixed pixels for text or what holds it. (for DS-P1, DS-P3)
- **DS-10** Where more contrast is asked for, by `prefers-contrast: more` or the root, the active scheme changes to its high-contrast variant, in which `border` has a contrast of 3:1 and `muted-foreground` of 7:1. (for DS-P1, DS-P3)
- **DS-11** Where less motion is asked for, by `prefers-reduced-motion: reduce` or the root, no component moves or fades; a change of state appears at once. (for DS-P3)
- **DS-12** Where the root turns art off, nothing marked as decorative scenery (`data-scenery`) is shown, and none leaves an empty frame.
  No control, text or other part of the platform is ever marked so. (for DS-P3)

### Atmosphere

Constrained by [presentation](../../../docs/product/experience/reading-and-choosing.md#presentation).

- **DS-15** An appearance that content or a part of it supplies sets only the ambience tokens (backdrop, tint of a picture, scenery), which no component reads: controls, status, focus and text in its area keep the platform's colors.
  What opens [above the page](#above-the-page) takes the root's theme, never the appearance of the area it was opened from. (for DS-P4)

### Every part

Constrained by [accessibility](../../../docs/product/policies/accessibility.md#required-behavior).
"Interactive" is a family that a person operates.

- **DS-20** Each interactive family follows the [WAI-ARIA pattern](https://www.w3.org/WAI/ARIA/apg/patterns/) that the [family table](README.md#public-contract) names for it: its roles, states and properties, and its keyboard interaction. (for DS-P2)
- **DS-22** Everything that can have the focus, except the parts of DS-58, shows a solid outline of 2 px in `ring`, set off from it, when the keyboard brings the focus there, and a caller's `className` does not remove it.
  A group around an input (Input Group, the chips of Combobox) draws it itself ([SC 2.4.7](https://www.w3.org/TR/WCAG22/#focus-visible)). (for DS-P2)
- **DS-23** Everything that can be pressed, except the handle of DS-58, is at least 24 × 24 CSS px, or, where smaller, is activated by its label as well, and a circle of 24 px around its middle overlaps nothing else that can be pressed ([SC 2.5.8](https://www.w3.org/TR/WCAG22/#target-size-minimum)). (for DS-P2)
- **DS-58** The handle between two panes meets DS-22 and DS-23, and the inside of a Scroll Area DS-22.
  The item that the keyboard has reached in a list of Select, Combobox or Dropdown Menu shows it as DS-22 says, also in forced-colors mode. (not built) (for DS-P2)
- **DS-24** Each interactive family looks different when idle, focused by keyboard, disabled and invalid (`aria-invalid`), and one that can be chosen also when it is checked or selected.
  No state shows by color alone, except that of the item in DS-58 ([SC 1.4.1](https://www.w3.org/TR/WCAG22/#use-of-color)). (for DS-P1, DS-P2)
- **DS-59** Each interactive family also looks different under the pointer. (not built) (no reason found)
- **DS-14** In forced-colors mode, where the browser replaces all colors by a few of the system, the focus, the edges of controls, what is checked or selected and the current item stay visible, except what DS-58 and DS-67 name. (for DS-P1, DS-P2)
- **DS-67** In forced-colors mode the chosen tab of Tabs and the current page of Pagination stay visible too. (not built) (for DS-P1, DS-P2)
- **DS-25** A disabled control does nothing when it is pressed, by pointer or keyboard, and tells assistive technology that it is disabled.
  A Button that a disabled `fieldset` disables looks disabled too. (for DS-P2)
- **DS-35** At a width of 320 CSS px, with text at 200 % and with the [spacing of WCAG](https://www.w3.org/TR/WCAG22/#text-spacing), no component, except those of DS-68, clips, shortens or overlaps its text or hides a control; the content wraps and the page scrolls only downwards ([SC 1.4.4](https://www.w3.org/TR/WCAG22/#resize-text), [1.4.10](https://www.w3.org/TR/WCAG22/#reflow)). (for DS-P1)
- **DS-68** At that width and text size, a label longer than its place wraps inside a Badge, a tab, the trigger or an option of a Select and a Button of any size, is not cut off, and does not widen the page. (not built) (for DS-P1)
- **DS-34** Every component passes `ref`, native attributes and event handlers on to its native element, and `className` too; a `className` that is a function receives the state of the component.
  A Button is of `type="button"` unless the caller says otherwise.
  Without the last, any button inside a form would send it. (for DS-P10)

### Above the page

What opens above the page is a Dialog, Alert Dialog, Sheet, Popover, Dropdown Menu or Tooltip, or the list of a Select or Combobox.

- **DS-17** What opens stands above the page, in the order in which it was opened, a nested one never beneath its parent; closing one leads back to the one beneath it.
  Without it, a list that was opened in a dialog could lie hidden under it. (for DS-P2)
- **DS-21** A modal (Dialog, Alert Dialog, Sheet) takes the focus when it opens, keeps it while it is open, and returns it to what opened it; Escape closes only the topmost one. (for DS-P2)
- **DS-69** A Dialog is no higher than the window, and what does not fit in it scrolls inside, so that in a window of 320 × 256 CSS px it can be read to its end and closed.
  Without it, at 400 % its buttons would lie outside the window, out of reach. (for DS-P1, DS-P2)
- **DS-32** The action of an Alert Dialog is an ordinary button, which neither runs a command nor closes the dialog by itself, and Cancel never runs it. (for DS-P6)
- **DS-29** The text of a Tooltip appears under the pointer and on keyboard focus, stays while the pointer is over it and goes with Escape ([SC 1.4.13](https://www.w3.org/TR/WCAG22/#content-on-hover-or-focus)).
  It is never the only place of something essential. (for DS-P1, DS-P2)

### Buttons and links

- **DS-43** A `pending` Button shows a Spinner before its text, in place of an icon, and looks disabled, also under the pointer.
  It keeps its name and the focus, ignores pointer and keyboard, does not submit its form, and has `aria-disabled="true"` instead of `disabled`.
  Without that, the focus would be lost with the press. (for DS-P2, DS-P5)
- **DS-52** ActionButton is a Button for a command that takes time, of the size `touch` by default.
  While its `status` is `pending`, so is the button (DS-43), and `pendingLabel` is announced in a `status` region that was there, empty, before.
  When it is `failed`, `failure` stands under the button as an alert, and the button works again. (for DS-P5)
- **DS-44** The sizes `touch` and `choice` of Button and ButtonLink are at least 44 CSS px high at the default text size, and wrap their text instead of growing wider than their container.
  `touch` centers it; `choice`, for an option written as a sentence, begins it at the start. (for DS-P1, DS-P2)
- **DS-45** ButtonLink looks like a Button, in the same variants and sizes, and TextLink is the link inside text.
  Both are a real `<a href>`, or the caller's own link element through `render`, and never have the role of a button.
  Without that, a screen reader would announce an action where there is an address. (for DS-P2, DS-P8)
- **DS-30** In a Breadcrumb and a Pagination, every item that leads elsewhere is a real `<a href>` link, and the current one has `aria-current`. (for DS-P2)
- **DS-60** The current item of a Breadcrumb or a Pagination is no link. (not built)
  Without it, a screen reader offers a link to the page that the reader is already on. (for DS-P2)

### Fields

- **DS-33** In a Field, FieldLabel names and activates its one control, and FieldDescription, then FieldError, describe it, without an identifier from the caller.
  It holds for Input, Textarea, Select, Combobox, Checkbox and Switch, also with an identifier of its own.
  A Radio Group is described alike, FieldTitle names it, and each FieldItem links an option to its FieldLabel. (for DS-P2)
- **DS-62** A control in a Field is exposed as invalid exactly while the caller says so and it is not disabled; the browser's own validation never marks it.
  FieldError then appears as an alert beside the description, and does not move the focus. (for DS-P2, DS-P5)
- **DS-27** A control of Combobox that shows no text (clear, open, remove a chip) takes its name from the caller; without one, or with a blank one, the component throws instead of showing it.
  An icon-only Button and a Spinner are named by the caller, with `aria-label` or `aria-labelledby`. (for DS-P2)
- **DS-31** Select and Combobox show the label of an item, while their value stays the caller's identifier.
  Without it, a person would read an identifier, or the screen would receive a label in its place. (for DS-P1, DS-P10)

### Page parts

- **DS-46** Page is the one `main` of a page, centered and with its padding, and the caller always names its `width`: `form` for fields or short text, `prose` for reading, `wide` for tables and regions side by side, `full` for a tool that uses the whole window. (for DS-P2, DS-P8)
- **DS-47** PageHeader holds the one `h1` of a page, with an optional description under it and optional actions beside it, which move below when there is no room.
  Either given as `null` or `false` is missing, and leaves no empty place. (for DS-P2, DS-P8)
- **DS-26** Alert and Badge say in text what they mean; color and icon only repeat it.
  An Alert is announced only when the caller gives it `role="status"` or `role="alert"`.
  Without the last, permanent text would interrupt a screen reader. (for DS-P1, DS-P5)
- **DS-51** While a Table is wider than its place, its container scrolls sideways, by keyboard too, as a focusable `region` with the table's name; while it fits, it is neither a region nor a stop for Tab.
  The name comes from the caller: a TableCaption, `aria-label` or `aria-labelledby`. (for DS-P2)
- **DS-50** LocalTime shows an ISO instant with its offset, in English and the browser's time zone, even a nameless one: a date and time with the zone, or a date alone without.
  The server and the first drawing show the same text, in UTC with the zone named.
  Its `<time>` carries the exact value; an invalid one throws. (for DS-P7)

### Waiting and failing

- **DS-28** A Spinner is hidden from assistive technology unless the caller names it, which makes it a `status`; a Skeleton says nothing; a Progress without a value shows and announces no percentage.
  Without the last, a wait would claim a progress that nobody knows. (for DS-P2, DS-P5)
- **DS-49** Loading wraps the skeleton that the caller gives it in a `status` whose required label is only for assistive technology.
  It appears together with its label, which many screen readers do not announce; a screen that must announce a change keeps a region of its own. (for DS-P2, DS-P5)
- **DS-48** ReadFailure is an alert that says in its title what could not be shown, with an optional description.
  Given `onRetry` it offers "Try again", which calls it without arguments, is pending while `retrying`, and handles its rejection, because the read itself shows the failure. (for DS-P5)
- **DS-70** ReadFailure announces "Loading…" only while a read runs that a press of "Try again" started.
  Without it, a screen reader hears nothing of the press. (for DS-P5)
- **DS-71** When a read that a press of "Try again" started ends and the ReadFailure stays, its alert is announced again.
  Without it, a second failure is heard by nobody who does not see the page. (for DS-P5)
- **DS-54** FirstRead stands where nothing has been read yet: its children, the Loading, until `failed`, then a ReadFailure for as long as it stays, so that "Try again" keeps the focus while the read starts over.
  The caller gives it another React `key` when it comes to stand for something else. (for DS-P2, DS-P5)
- **DS-64** When a read that was started with "Try again" succeeds, the keyboard focus stays in the region that was read. (not built)
  Without it, the focus is on nothing: a screen reader is not told where it is, and keys act on no part of the page. (for DS-P2)
- **DS-53** NextPage is an ActionButton that reads one more page of a list and announces "Loading…"; without a further page it is not there.
  When the page fails, `failure` is shown and the button tries again.
  When the last page takes away the focused button, the focus goes to the element of `listRef`; a focus elsewhere stays there. (for DS-P2, DS-P5)
- **DS-55** DefectNotice stands in place of a region that broke: an alert with the caller's title, which hands the defect to the browser's own `reportError` once.
  Without that, nobody who runs the application would hear of it. (for DS-P5)

### Leaving a page

- **DS-56** While a component calls `useLeaveWarning` with a sentence, closing or reloading the page asks for confirmation, in the browser's words, and `askBeforeLeaving`, given to a link's `onNavigate`, asks with that sentence and stops the navigation on a no.
  Several are one question, each sentence once.
  With `null`, or after the component is gone, its warning is not asked. (for DS-P6)

### Examples of every part

An example, in Storybook's word a story, shows one part in one state, on its own; it is never part of the application.

- **DS-36** Every family has a Storybook story, shown in both schemes, with invented data only.
  There every story, except those of DS-65, passes the automatic check (axe) of the WCAG 2.2 A and AA rules.
  Without it, a part that became hard to read or to operate could pass unseen. (for DS-P1, DS-P2)
- **DS-65** The stories that show several parts together, alone and inside an atmosphere, pass the same check, and the stories of a family show each state of DS-24 and DS-59 that it has. (not built)
  Without it, a control that its surroundings or its state make hard to read would pass unseen. (for DS-P1, DS-P2)

### Public surface

- **DS-42** The entry `.` exports at runtime exactly the names under [Offers](#offers), and `./theme.css` is a style sheet and exports no name.
  There is no other entry, and both are source that the host compiles, without a build. (for DS-P10)
- **DS-19** The entry `.` and Card, Alert, Skeleton, Spinner, Empty, Page and Loading are no client modules: they are drawn on the server and add no JavaScript to a page. (for DS-P9)
- **DS-38** No module acts when it is loaded, and `package.json` (`sideEffects`) says so of everything but the style sheets.
  Without that word, the build would send a page every part, used or not. (for DS-P9)
- **DS-39** The source imports only its declared dependencies and its own files: no `@offscreen/*` package, `next`, server-only module or Node built-in, and no relative path that leaves the package.
  Without it, code for the server could reach a browser with any screen, or a part would work only inside one application. (for DS-P10)

## Services

None: a web package has no server-side services; its parts are the [files](#files).

## Files

Design System is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)). Which pattern or native element each family is, and whether it renders on the server, is in the [family table](README.md#public-contract).

| Folder        | Holds                                                                        | May import from         |
| ------------- | ---------------------------------------------------------------------------- | ----------------------- |
| `./`          | The public entry, which no component imports, and the class merge they share | `components/`, `hooks/` |
| `components/` | The primitives, one family a file or two                                     | `./`                    |
| `hooks/`      | The one hook, with the function a link asks                                  | none                    |
| `styles/`     | The two stylesheets: `theme.css` and `shadcn.css`                            | none                    |

Every component file is bound by DS-2, DS-9, DS-11 and DS-34 to DS-36, and one that a person operates also by DS-20 and DS-22 to DS-25; which parts do not meet one of them yet is under [Open questions](#open-questions).
The rows name what is particular to a family. No component file holds wording of the product, data, requests or state beyond its own interaction (DS-41).

| File                            | Its job                                                                                                                                                                                        | Must not hold                                                                                                                                                                          |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`                      | The root entry: re-exports by name the families a consumer may use (DS-19, DS-42).                                                                                                             | Anything but exports; no client directive and no variant helper                                                                                                                        |
| `class-name.ts`                 | Adds a family's classes to the caller's `className`, keeping a function `className` a function of the component state (DS-34). Not exported (DS-42).                                           | Class strings of a family, or anything but that merge                                                                                                                                  |
| `hooks/use-leave-warning.ts`    | The warnings that are mounted, the question of the browser and the question of a link (DS-56).                                                                                                 | When something would be lost and the sentence that says so, which the caller owns                                                                                                      |
| `components/alert.tsx`          | A notice with a title, description and action slot; its meaning is its text, and it announces nothing unless the caller gives a live role (DS-19, DS-26).                                      | A short status label on an item (`components/badge.tsx`); a question that must be answered before going on (`components/alert-dialog.tsx`)                                             |
| `components/action-button.tsx`  | A command's button with its announced wait and its failure (DS-52). Uses Button and Alert.                                                                                                     | The request and the guard against a second press, which the caller owns; a failed read (`components/read-failure.tsx`)                                                                 |
| `components/alert-dialog.tsx`   | A modal question that is answered by an action or Cancel; the action is a plain button that neither runs nor closes anything by itself (DS-15, DS-17, DS-21, DS-32). Uses Button.              | A task or form the person may dismiss (`components/dialog.tsx`); an inline notice (`components/alert.tsx`)                                                                             |
| `components/badge.tsx`          | A short label that states a status or category in text (DS-26).                                                                                                                                | A message with a title and explanation (`components/alert.tsx`)                                                                                                                        |
| `components/breadcrumb.tsx`     | The trail of links to where the person is, with the current item marked (DS-30, DS-60).                                                                                                        | Moving between numbered pages of one list (`components/pagination.tsx`)                                                                                                                |
| `components/button.tsx`         | The action button, the look of its variants and sizes, and its pending state (DS-25, DS-34, DS-43, DS-44).                                                                                     | Going to an address (`components/button-link.tsx`); announcing what the press led to, which the caller does                                                                            |
| `components/button-link.tsx`    | A link that looks like a Button, for going to an address (DS-44, DS-45). Takes its look from Button.                                                                                           | A command (`components/button.tsx`); a link inside text (`components/text-link.tsx`)                                                                                                   |
| `components/card.tsx`           | A bordered region with a header and content (DS-19). Its title, description, action and footer parts are not exported.                                                                         | Product content and headings, which the caller supplies                                                                                                                                |
| `components/checkbox.tsx`       | One on or off choice that the person ticks; its checked state stays visible in forced colors (DS-14).                                                                                          | A setting shown as on or off (`components/switch.tsx`); one of several exclusive choices (`components/radio-group.tsx`); the label text (`components/field.tsx`)                       |
| `components/collapsible.tsx`    | A trigger that shows and hides one region in place.                                                                                                                                            | Content floating over the page (`components/popover.tsx`); switching between sibling views (`components/tabs.tsx`)                                                                     |
| `components/combobox.tsx`       | A text input that filters a list of options; shows labels while its value stays the identifier, and refuses an unnamed trigger or clear (DS-15, DS-22, DS-27, DS-31, DS-58). Uses Input Group. | A choice from a list without typing (`components/select.tsx`); the chips (`components/combobox-chips.tsx`); the options, their labels and the control names, which the caller supplies |
| `components/combobox-chips.tsx` | The chips of a Combobox with multiple selection: the wrapper with the focus outline, each chip with its remove control, and the text input among them (DS-22, DS-27). Uses Button.             | The option list, its popup or the single-value input (`components/combobox.tsx`)                                                                                                       |
| `components/defect-notice.tsx`  | The notice in place of a broken region, which hands the defect to the browser once (DS-55). Uses Alert.                                                                                        | Catching the defect, or sending it anywhere                                                                                                                                            |
| `components/dialog.tsx`         | A modal window for a task, with its title, description and close control (DS-15, DS-17, DS-21, DS-69). Uses Button.                                                                            | A question that must be answered (`components/alert-dialog.tsx`); a panel from an edge of the screen (`components/sheet.tsx`)                                                          |
| `components/dropdown-menu.tsx`  | A button that opens a menu of commands, with groups, checkbox and radio items and submenus (DS-15, DS-17, DS-58).                                                                              | Choosing a form value (`components/select.tsx`); free content next to a trigger (`components/popover.tsx`)                                                                             |
| `components/empty.tsx`          | What a region shows when it has nothing: media, title, description and the next step (DS-19).                                                                                                  | Loading (`components/loading.tsx`) or a failed read (`components/read-failure.tsx`); the wording, which the caller supplies                                                            |
| `components/field.tsx`          | A form field: the label, description and error text around one control, laid out and linked to it, and the same for the options of a Radio Group (DS-33, DS-62).                               | Validation and the wording, which the caller supplies; the control itself                                                                                                              |
| `components/first-read.tsx`     | A region with nothing read yet: loading, and from its first failure on the failure (DS-54, DS-64). Uses Read Failure.                                                                          | The read, or a refusal, which the caller shows instead; a failed refresh beside what was read (`components/read-failure.tsx`)                                                          |
| `components/input-group.tsx`    | A text control with addons and buttons inside one outline drawn on the wrapper; pressing the non-button part of an addon focuses the input (DS-22). Uses Button, Input and Textarea.           | A list of options under the input (`components/combobox.tsx`)                                                                                                                          |
| `components/input.tsx`          | The single-line native text input with its states (DS-24).                                                                                                                                     | Its label and error text (`components/field.tsx`); several lines (`components/textarea.tsx`)                                                                                           |
| `components/loading.tsx`        | A region that is still being read: the label for assistive technology and, as children, the skeleton (DS-19, DS-49).                                                                           | The shape of the skeleton (`components/skeleton.tsx`); a wait inside a control (`components/button.tsx`); a change that must be announced, for which the screen keeps a mounted region |
| `components/local-time.tsx`     | An instant, first in UTC as the server printed it, then in the reader's zone (DS-50).                                                                                                          | Relative time; sentences around the date, which the caller writes; any other date formatting                                                                                           |
| `components/next-page.tsx`      | The button for one more page of a list, and where the focus goes when it is gone (DS-53). Uses Action Button.                                                                                  | The list, the read and its wording, which the caller owns; links between pages (`components/pagination.tsx`)                                                                           |
| `components/page.tsx`           | The frame of a page: Page, its `main` and width, and PageHeader, its `h1`, description and actions (DS-19, DS-46, DS-47).                                                                      | The site header and navigation, which the host owns; headings inside the content                                                                                                       |
| `components/pagination.tsx`     | A navigation landmark of real links between pages, the current one marked (DS-30, DS-60). Uses ButtonLink.                                                                                     | A button that loads more in place; the addresses, which the caller supplies                                                                                                            |
| `components/popover.tsx`        | A non-modal floating panel opened by a trigger (DS-15, DS-17).                                                                                                                                 | A short description shown on hover or focus (`components/tooltip.tsx`); anything that must hold focus (`components/dialog.tsx`)                                                        |
| `components/progress.tsx`       | A progress bar with label and value; without a value it is indeterminate and states no percentage (DS-28).                                                                                     | Waiting with no bar (`components/spinner.tsx`); the value and label, which the caller supplies                                                                                         |
| `components/radio-group.tsx`    | Exactly one choice among a few visible options; checked state stays visible in forced colors (DS-14).                                                                                          | Independent choices (`components/checkbox.tsx`); a long list (`components/select.tsx`)                                                                                                 |
| `components/read-failure.tsx`   | A read that failed: what could not be shown and "Try again" (DS-48, DS-70, DS-71). Uses Alert and Button.                                                                                      | A refused command, or a notice of another kind (`components/alert.tsx`); the read itself and whether it is retrying, which the caller owns                                             |
| `components/resizable.tsx`      | Panels with a handle that resizes and collapses them by pointer or keyboard, on react-resizable-panels (DS-58).                                                                                | A line that only divides content (`components/separator.tsx`); panel sizes kept between visits, which the caller owns                                                                  |
| `components/scroll-area.tsx`    | A region that scrolls natively, with a themed scrollbar (DS-58).                                                                                                                               | Height or width, which the caller supplies                                                                                                                                             |
| `components/select.tsx`         | A closed control that opens a listbox of options; shows the label while its value stays the identifier (DS-15, DS-31, DS-58).                                                                  | Typing to filter (`components/combobox.tsx`); commands (`components/dropdown-menu.tsx`)                                                                                                |
| `components/separator.tsx`      | A line that divides content, horizontal or vertical.                                                                                                                                           | Dragging to resize (`ResizableHandle` in `components/resizable.tsx`)                                                                                                                   |
| `components/sheet.tsx`          | A modal panel attached to one edge of the screen (DS-15, DS-17, DS-21). Uses Button.                                                                                                           | A centered task (`components/dialog.tsx`) or a question (`components/alert-dialog.tsx`); a side panel that stays beside the page (`components/resizable.tsx`)                          |
| `components/skeleton.tsx`       | An inert placeholder for content that is loading (DS-19, DS-28).                                                                                                                               | A name for what loads (`components/loading.tsx`)                                                                                                                                       |
| `components/spinner.tsx`        | A turning icon, hidden from assistive technology unless the caller names it as a status (DS-27, DS-28).                                                                                        | A measured amount (`components/progress.tsx`); the name, which the caller supplies                                                                                                     |
| `components/switch.tsx`         | A setting that is on or off and reads as a switch; its checked state stays visible in forced colors (DS-14).                                                                                   | A choice submitted with a form, such as consent (`components/checkbox.tsx`)                                                                                                            |
| `components/table.tsx`          | The native table elements, in a container that scrolls sideways, by keyboard too (DS-51).                                                                                                      | Sorting, selection, paging and the data, which the caller supplies                                                                                                                     |
| `components/tabs.tsx`           | Sibling views of which one shows, chosen from a tab list.                                                                                                                                      | Views that have their own address, which are links; one region shown or hidden (`components/collapsible.tsx`)                                                                          |
| `components/text-link.tsx`      | A link inside text, in the link color and underlined (DS-45).                                                                                                                                  | A link that looks like a button (`components/button-link.tsx`)                                                                                                                         |
| `components/textarea.tsx`       | The multi-line native text input with its states (DS-24), which joins the Field around it (DS-33).                                                                                             | Its label and error text (`components/field.tsx`)                                                                                                                                      |
| `components/tooltip.tsx`        | A short description of a control shown on hover and keyboard focus (DS-15, DS-29).                                                                                                             | Essential information or controls (`components/popover.tsx` for anything to operate)                                                                                                   |

The stylesheets have no table row, because [`pnpm check:trace`](../../../.agents/rules/service-structure.md#the-file-list) reads every row as a script file:

- `styles/theme.css`, the `./theme.css` export (DS-42): the semantic tokens, the light, dark and high-contrast schemes and the root display settings (DS-1, DS-2, DS-4, DS-6, DS-8, DS-10 to DS-12, DS-14, DS-15, DS-22), and the import of `shadcn.css`. It holds no rule for one component; that is a class in the component's file.
- `styles/shadcn.css`: a verbatim upstream copy of the state variants, keyframes and utilities the component classes use ([source and hash](README.md#source-owned-shared-stylesheet)). It holds no token or local edit; those go in `theme.css`.

## Owned data

None: the package stores nothing.

## Invariants

- **DS-40** A person's display and accessibility settings outrank the theme of the platform, the lasting look of the content and the look of one part of it.
  No appearance of content removes the visible focus, hides text, clips an option or switches a setting off. (for DS-P3, DS-P4)
- **DS-41** The package holds no state but that of a component's own interaction and the mounted warnings (DS-56), asks no server and stores nothing in the browser. (inspection)
  Without it, what a screen shows could outlive the session that it belongs to. (for DS-P10)

## Bounds

None: how much a part is given to show is its caller's, and the sizes that WCAG sets are in the statements that name them.

## Best effort

None: a part is drawn as its caller asks, or its caller hears of the error.

## Concerns

| Concern                   | Answer                                                                                                                             |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | None: the package knows no person; a control that is disabled or missing here protects nothing, the server decides.                |
| Untrusted input           | None: a part shows the text that its caller gives it as text, never as HTML.                                                       |
| Secrets and personal data | DS-41; DefectNotice hands on a defect that can hold private text, and [Web](../../../apps/web/REQUIREMENTS.md) (WEB-51) reduces it |
| Concurrent calls          | DS-43, DS-52, DS-56: a press while one is under way does nothing, and several warnings are one question                            |
| Repetition and retry      | DS-43, DS-48, DS-53, DS-54; the guard against a second command is its caller's                                                     |
| A dependency fails        | DS-48, DS-52 to DS-55                                                                                                              |
| Atomicity                 | None: nothing is written here.                                                                                                     |
| Retention and erasure     | None: nothing is stored here (DS-41).                                                                                              |
| Telemetry                 | DS-55: the package records nothing itself.                                                                                         |
| Paid or external calls    | None: the package sends nothing (DS-41).                                                                                           |

## Not required

- Keeping a person's display settings ([AuthN](../../platform/authn/REQUIREMENTS.md), AN-54) and writing them on the root element ([Web](../../../apps/web/REQUIREMENTS.md), WEB-50).
- Saying which link leads away and what would be lost, sending a command and guarding it against a second one, announcing how it ended, catching a defect, giving LocalTime a valid instant with its offset, making the element of `listRef` able to take the focus, and showing a FirstRead only while there is nothing to show: the screen that uses the part.
- Keeping a screen's `className` from hiding text or the focus: [the rule for screens](../../../.agents/rules/web-interface.md#using-the-design-system).
- Parts of the product, such as the reading surface, the options and the journal, and their wording, except the general words "Try again", "Loading…" and "Close": the web feature packages.
- Making the appearance of content: whoever supplies the content, for a story the Storyteller. This package only bounds what an appearance may change (DS-15).
- Families that no screen needs yet, such as a context menu or a tree: they are added on demand ([design system rule](../../../.agents/rules/web-interface.md#maintaining-the-design-system)).
- Layout from right to left and translated words of components: no product page names another language yet.

## Open questions

### Defects to fix

- **DS-58:** the handle between two panes shows a ring of 1 px for the focus and takes the pointer on 4 px (`src/components/resizable.tsx`); a Scroll Area shows a ring and no outline (`src/components/scroll-area.tsx`). The item that the keyboard has reached in a list shows only another background, with a contrast of about 1.1:1, and in forced colors an outline that differs from that of the others only in color (`select.tsx`, `combobox.tsx`, `dropdown-menu.tsx`).
- **DS-60:** the current item of a Breadcrumb has the role of a link that is disabled (`src/components/breadcrumb.tsx`), and that of a Pagination is an ordinary link (`src/components/pagination.tsx`).
- **DS-64:** the "Try again" of FirstRead goes away with the failure and takes the focus with it (`src/components/first-read.tsx`); the archive waits for it ([library](../library/REQUIREMENTS.md), LW-36).
- **DS-65:** two files of stories switch the check off (`stories/expression-isolation.stories.tsx`, `stories/composition.stories.tsx`). They pass it when it is on. No story shows a part under the pointer or focused by keyboard, and few show one that is invalid (`stories/`).
- **DS-67:** in forced colors the chosen tab and the current page look like the others (`src/components/tabs.tsx`, `src/components/pagination.tsx`).
- **DS-68:** a label of 55 characters widens a page of 320 px, with text at 200 %, to more than 700 px (`src/components/button.tsx`, `badge.tsx`, `select.tsx`, `tabs.tsx`). An option of an open Select is cut off there.
- **Defect:** a placeholder differs from the background by 1.04 to 1 in light and 1.18 in dark, and the word that something is loading is there for screen readers only, so to the eye a wait looks like an empty page. This was calculated, not seen. Decides: the tech lead, how. Waits: DS-P1 ([#368](https://github.com/DenisSkulovic/offscreen-rpg/issues/368)).
- **Defect:** Alert Dialog and Sheet have no greatest height and do not scroll inside as a Dialog does (DS-69), so on a small window or at 400 % their buttons can lie outside it. Decides: the tech lead, how. Waits: DS-21 ([#368](https://github.com/DenisSkulovic/offscreen-rpg/issues/368)).
- **Defect:** the red button under the pointer has a contrast of 4.40 to 1 in light and 4.09 in dark, where 4.5 is needed. This was calculated, not seen. Decides: the tech lead, how. Waits: DS-6 ([#368](https://github.com/DenisSkulovic/offscreen-rpg/issues/368)).
- **Defect:** the README names the tooltip pattern for Tooltip without saying that, as its library says itself, a tooltip does not serve screen readers, so a screen may rely on it for them. Decides: the tech lead, how. Waits: DS-29 ([#368](https://github.com/DenisSkulovic/offscreen-rpg/issues/368)).
- **Defect:** the components use four style names that are defined nowhere (`cn-font-heading`, `cn-menu-target`, `cn-menu-translucent`, `cn-rtl-flip`), so they do nothing and mislead whoever reads them. Decides: the tech lead, how ([#368](https://github.com/DenisSkulovic/offscreen-rpg/issues/368)).

### Questions for the owner

No question about a person or the product was found that a product page or common practice does not answer.

### For the tech lead to find out

- **Needs clarification:** what goes wrong when a control does not look different under the pointer? Buttons, links and tabs do; Input, Textarea, Checkbox, Radio Group, Switch and others do not. No page asks for it, WCAG does not either, and the keyboard focus shows in any case. Recommended: ask for it only of buttons, links and items of a list. Decides: the tech lead. Waits: DS-59.
- **Needs clarification:** should the close control of Dialog and Sheet take its name from the caller? It shows no text and is always announced as "Close", which is right as long as the product speaks English. Recommended: leave it so until there is a second language. Decides: the tech lead. Waits: DS-27.
- **Needs clarification:** what happens when the icon of an Input Group is pressed? The focus goes to an input, never to a textarea, and no statement asks for either. Recommended: decide it with the first screen that uses an Input Group. Decides: the tech lead. Waits: nothing here.
- **Needs clarification:** who needs the families that no screen uses today: Alert Dialog, Breadcrumb, Collapsible, Combobox, Dropdown Menu, Input Group, Pagination, Popover, Scroll Area, Separator, Sheet, Spinner by itself, Switch, Tabs and Tooltip? They are finished, and a page that does not use them does not carry them (DS-38), but each is kept and checked. Decides: the tech lead, by naming the planned screen. Waits: nothing here.
- **Needs clarification:** when does content get a look of its own? The ambience tokens and the no-art setting are ready, and nothing sets or uses them. Decides: the tech lead proposes it with the first content that brings one. Waits: DS-P4, DS-12, DS-15.
