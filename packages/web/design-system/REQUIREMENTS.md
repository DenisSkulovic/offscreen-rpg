# Design System requirements

Component requirements of `@offscreen/design-system`, ID prefix `DS`. **Owns:** the semantic design tokens, the light, dark and preference-driven themes, and the accessible, product-neutral UI primitives every web surface is built from. **Does not own:** product screens, copy and behavior (the web feature packages), where personal settings are stored ([settings](../../../docs/product/experience/settings.md)), or the art direction, which is guidance in the [README](README.md#visual-language). The source map, provenance and development notes are in the [README](README.md).

## Purpose

One visual and interaction foundation for the Storyhand web product, so that every surface reads, behaves and is operated the same way, and so that a story's atmosphere can never change what a control means. Consumers: `apps/web`, which imports the theme, and the web packages `admin`, `authn`, `library`, `stories`, `story-play` and `story-workbench`, which import the primitives.

## Required behavior

**Semantic tokens.** Constrained by [one styling system](../../../.agents/rules/stack-web.md#styling--tailwind-css-v4--shadcnui).

- **DS-1** `@offscreen/design-system/theme.css` defines every color as a semantic role: the surfaces `background`, `card`, `popover`, `primary`, `secondary`, `muted`, `accent`, `destructive`, `success`, `warning` and `info`, each paired with a `-foreground` role meant to be read on it, and the single roles `border`, `input`, `ring`, `link` and `scrim` (the backdrop behind a modal). Each role is available as a Tailwind color utility (`bg-card`, `text-muted-foreground`).
- **DS-2** The theme defines the radius scale and the font families as tokens. Spacing, font sizes and breakpoints are Tailwind's default scales, in `rem`.
- **DS-3** No component in this package uses a color, radius or font that is not a theme token, except the system colors forced-colors mode requires (DS-14).

**Color schemes.** Constrained by [accessibility](../../../docs/product/policies/accessibility.md#required-behavior).

- **DS-4** The theme has a light and a dark scheme with the same roles. By default the scheme follows the operating system's `prefers-color-scheme`.
- **DS-5** Each scheme sets the CSS `color-scheme` property, so native form controls, scrollbars and the canvas match it.
- **DS-6** In both schemes, every `-foreground` role on its paired surface, and `foreground`, `muted-foreground` and `link` on `background`, `card` and `popover`, has a contrast ratio of at least 4.5:1 ([WCAG 2.2 SC 1.4.3](https://www.w3.org/TR/WCAG22/#contrast-minimum)).
- **DS-7** In both schemes, `input` and `ring` have a contrast ratio of at least 3:1 against `background`, `card` and `popover` ([SC 1.4.11](https://www.w3.org/TR/WCAG22/#non-text-contrast)). `border` is decorative and has no contrast requirement; no control is identifiable only by a `border`-colored edge.

**Display preferences.** Constrained by [personal settings](../../../docs/product/experience/settings.md#personal-settings) and [presentation](../../../docs/product/experience/reading-and-choosing.md#presentation). The host applies a participant's settings to the document root; this package defines what each setting does to every component.

- **DS-8** The root settings are an interface the host renders into the server HTML: one attribute each for color scheme, contrast, motion and art, and the root font size for text size. Their names and values are the interface specification in the [README](README.md#display-settings-interface). An absent or unknown value means "follow the operating system" (or, for art, "on"). (not built: waits for AN-54 and WEB-50)
- **DS-9** Where the host sets a text size on the root, all text and every control scale with it: component dimensions are in `rem` or `em`, never fixed pixels for text or text containers.
- **DS-10** Where more contrast is requested, by the operating system (`prefers-contrast: more`) or the host's root setting, the theme switches to a high-contrast variant of the active scheme in which `border` meets 3:1 and `muted-foreground` meets 7:1.
- **DS-11** Where reduced motion is requested, by the operating system (`prefers-reduced-motion: reduce`) or the host's root setting, no component animates or transitions; state changes appear immediately.
- **DS-12** Where the host's root setting turns art off, no element marked as decorative scenery is shown and none leaves an empty frame; no platform role, control or text is ever marked as scenery.
- **DS-13** Where the host sets an explicit light or dark scheme on the root, it overrides `prefers-color-scheme`, with no flash of the other scheme on load.

**Forced colors.** Constrained by [accessibility](../../../docs/product/policies/accessibility.md#required-behavior).

- **DS-14** In forced-colors mode, focus indicators, control boundaries, checked and selected states and the current item stay visible, using system colors.

**Atmosphere isolation.** Constrained by [presentation](../../../docs/product/experience/reading-and-choosing.md#presentation) and [no artistic exception](../../../docs/product/policies/accessibility.md#invariants).

- **DS-15** Where a story or scene supplies an appearance, it sets only ambience tokens (backdrop, illustration tint, scenery), which no primitive reads. Controls, status, focus and text inside the story area keep the platform tokens.
- **DS-16** An overlay (Dialog, Alert Dialog, Sheet, Popover, Dropdown Menu, Select and Combobox lists, Tooltip) renders in a portal and takes the root theme, never the appearance of the area it was opened from.
- **DS-17** Open overlays stack above page content in the order they were opened; a nested overlay is never drawn beneath its parent, and closing one returns to the one beneath it.

**Primitives.** Constrained by [accessibility](../../../docs/product/policies/accessibility.md#required-behavior) and the [component conventions](../../../.agents/rules/stack-web.md#components).

- **DS-18** The package exports by name from its root the families in the [family table](README.md#public-contract). It exports no variant helper, hook or wildcard, and its root module is not a client module.
- **DS-19** A family without interaction state (Card, Table, Label, Alert, Skeleton, Empty) is not a client module, so it adds no client JavaScript and renders in a React Server Component.
- **DS-20** Each interactive family implements the [WAI-ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/patterns/) pattern named for it in the [family table](README.md#public-contract): its roles, states and properties, and its keyboard interaction.
- **DS-21** A modal (Dialog, Alert Dialog, Sheet) moves focus into itself on open, keeps focus inside while open, closes only the topmost modal on Escape, and returns focus to the element that opened it.
- **DS-22** Every focusable element shows a solid 2 px `ring` outline on keyboard focus, offset from the element, and a consumer `className` does not remove it. A composite input (Input Group, Combobox chips) draws it on its wrapper ([SC 2.4.7](https://www.w3.org/TR/WCAG22/#focus-visible)).
- **DS-23** Every pointer target meets [SC 2.5.8](https://www.w3.org/TR/WCAG22/#target-size-minimum): at least 24 × 24 CSS px, or a smaller control (a checkbox or radio) whose associated label also activates it and whose 24 px circle overlaps no other target.
- **DS-24** Each interactive family shows distinct idle, hover, keyboard-focus, disabled and invalid (`aria-invalid`) states, and a selectable one also shows checked or selected. No state is shown by color alone ([SC 1.4.1](https://www.w3.org/TR/WCAG22/#use-of-color)).
- **DS-25** A disabled control does not activate by pointer or keyboard, and exposes its disabled state to assistive technology.
- **DS-26** Alert and Badge carry their meaning in text; color and icon only repeat it. Alert sets no live region by itself: the caller sets `role="status"` or `role="alert"`.
- **DS-27** A control the package renders without visible text (combobox clear, trigger and chip remove) takes its accessible name from a required caller prop; if the name is missing or blank, the component throws at render and never shows an unnamed control. An icon-only Button and a Spinner are named by the caller with `aria-label` or `aria-labelledby`.
- **DS-28** Spinner is hidden from assistive technology unless the caller names it, which exposes it as `role="status"`. Progress without a value is indeterminate and announces no percentage. Skeleton is inert.
- **DS-29** Tooltip content appears on hover and on keyboard focus, stays while the pointer is over it, and is dismissed with Escape ([SC 1.4.13](https://www.w3.org/TR/WCAG22/#content-on-hover-or-focus)). It is never the only place essential information appears.
- **DS-30** Breadcrumb and Pagination render real `<a href>` links and mark the current item with `aria-current`, without a link.
- **DS-31** Select and Combobox display an item's label while their value stays the caller's identifier.
- **DS-32** Alert Dialog's action is an ordinary button: choosing it neither runs a command nor closes the dialog by itself, and Cancel never runs it.
- **DS-33** Field infers no identifiers: Label is associated with its control by `htmlFor`, and the caller links description and error text with `aria-describedby`.
- **DS-34** Every primitive forwards `ref`, native attributes and event handlers to its native element and passes `className` to it; a function `className` receives the component state. Button defaults to `type="button"`.
- **DS-35** At a 320 CSS px viewport, with text enlarged to 200 % and with the [text spacing](https://www.w3.org/TR/WCAG22/#text-spacing) overrides, no primitive clips, truncates or overlaps its text or hides a control; content wraps and the page scrolls vertically ([SC 1.4.4](https://www.w3.org/TR/WCAG22/#resize-text), [1.4.10](https://www.w3.org/TR/WCAG22/#reflow), [1.4.12](https://www.w3.org/TR/WCAG22/#text-spacing)).

**Specimens.** Constrained by [the web stack's Storybook rule](../../../.agents/rules/stack-web.md#styling--tailwind-css-v4--shadcnui). Statements about rendered layout, focus, overlays and keyboard behavior are verified by browser tests in `test/browser/`, every story renders under axe in both schemes, and the rest by unit tests.

- **DS-36** Every exported family has a Storybook story showing each state in DS-24 that applies to it, in both schemes, with synthetic data only.
- **DS-37** Every story renders with no axe violation of the WCAG 2.2 A and AA rules, in both schemes.

**Package boundary.** Constrained by the [web family laws](../../../.agents/rules/architecture-boundaries.md#the-web-family--browser-side-packages).

- **DS-38** The public surface is `.` and `./theme.css`. The package is just-in-time: its exports are TypeScript and CSS source compiled by the host, with no build step.
- **DS-39** Its source imports only its declared dependencies and its own files: no `@offscreen/*` package, `next`, server-only module or Node built-in, and no relative import that leaves the package.
- **DS-42** The root `@offscreen/design-system` exports exactly these 160 components at runtime, and nothing else: `Alert`, `AlertAction`, `AlertDescription`, `AlertDialog`, `AlertDialogAction`, `AlertDialogCancel`, `AlertDialogContent`, `AlertDialogDescription`, `AlertDialogFooter`, `AlertDialogHeader`, `AlertDialogMedia`, `AlertDialogOverlay`, `AlertDialogPortal`, `AlertDialogTitle`, `AlertDialogTrigger`, `AlertTitle`, `Badge`, `Breadcrumb`, `BreadcrumbEllipsis`, `BreadcrumbItem`, `BreadcrumbLink`, `BreadcrumbList`, `BreadcrumbPage`, `BreadcrumbSeparator`, `Button`, `Card`, `CardContent`, `CardHeader`, `Checkbox`, `Collapsible`, `CollapsibleContent`, `CollapsibleTrigger`, `Combobox`, `ComboboxChip`, `ComboboxChips`, `ComboboxChipsInput`, `ComboboxCollection`, `ComboboxContent`, `ComboboxEmpty`, `ComboboxGroup`, `ComboboxInput`, `ComboboxItem`, `ComboboxLabel`, `ComboboxList`, `ComboboxSeparator`, `ComboboxTrigger`, `ComboboxValue`, `Dialog`, `DialogClose`, `DialogContent`, `DialogDescription`, `DialogFooter`, `DialogHeader`, `DialogOverlay`, `DialogPortal`, `DialogTitle`, `DialogTrigger`, `DropdownMenu`, `DropdownMenuCheckboxItem`, `DropdownMenuContent`, `DropdownMenuGroup`, `DropdownMenuItem`, `DropdownMenuLabel`, `DropdownMenuPortal`, `DropdownMenuRadioGroup`, `DropdownMenuRadioItem`, `DropdownMenuSeparator`, `DropdownMenuShortcut`, `DropdownMenuSub`, `DropdownMenuSubContent`, `DropdownMenuSubTrigger`, `DropdownMenuTrigger`, `Empty`, `EmptyContent`, `EmptyDescription`, `EmptyHeader`, `EmptyMedia`, `EmptyTitle`, `Field`, `FieldContent`, `FieldDescription`, `FieldError`, `FieldGroup`, `FieldLabel`, `FieldLegend`, `FieldSeparator`, `FieldSet`, `FieldTitle`, `Input`, `InputGroup`, `InputGroupAddon`, `InputGroupButton`, `InputGroupInput`, `InputGroupText`, `InputGroupTextarea`, `Label`, `Pagination`, `PaginationContent`, `PaginationEllipsis`, `PaginationItem`, `PaginationLink`, `PaginationNext`, `PaginationPrevious`, `Popover`, `PopoverContent`, `PopoverDescription`, `PopoverHeader`, `PopoverTitle`, `PopoverTrigger`, `Progress`, `ProgressIndicator`, `ProgressLabel`, `ProgressTrack`, `ProgressValue`, `RadioGroup`, `RadioGroupItem`, `ResizableHandle`, `ResizablePanel`, `ResizablePanelGroup`, `ScrollArea`, `ScrollBar`, `Select`, `SelectContent`, `SelectGroup`, `SelectItem`, `SelectLabel`, `SelectScrollDownButton`, `SelectScrollUpButton`, `SelectSeparator`, `SelectTrigger`, `SelectValue`, `Separator`, `Sheet`, `SheetClose`, `SheetContent`, `SheetDescription`, `SheetFooter`, `SheetHeader`, `SheetTitle`, `SheetTrigger`, `Skeleton`, `Spinner`, `Switch`, `Table`, `TableBody`, `TableCaption`, `TableCell`, `TableFooter`, `TableHead`, `TableHeader`, `TableRow`, `Tabs`, `TabsContent`, `TabsList`, `TabsTrigger`, `Textarea`, `Tooltip`, `TooltipContent`, `TooltipProvider`, `TooltipTrigger`. `@offscreen/design-system/theme.css` is a stylesheet and exports nothing at runtime.

## Invariants

- **DS-40** The participant's display and accessibility preferences outrank the platform theme, a story's identity and a scene's appearance. No story appearance or consumer styling removes focus visibility, hides text, clips an option or disables a preference.
- **DS-41** The package holds no state beyond a component's own interaction state, performs no I/O and stores nothing in the browser (inspection).

## Not required

- Storing a participant's display settings ([AN-54](../../platform/authn/REQUIREMENTS.md)) and rendering them on the document root ([WEB-50](../../../apps/web/REQUIREMENTS.md)).
- Product components (reading surface, option group, journal), copy and product state: the web feature packages.
- Generating a story's appearance: the Storyteller. This package only bounds what an appearance may change (DS-15).
- Families no consumer needs yet (Toast, Context Menu, Tree): added on demand under the [web stack rule](../../../.agents/rules/stack-web.md#web-package-shape).
- Right-to-left layout and translated component text: no product requirement names another language yet.
- A pending or loading Button variant: the caller disables the control and shows a named Spinner.
