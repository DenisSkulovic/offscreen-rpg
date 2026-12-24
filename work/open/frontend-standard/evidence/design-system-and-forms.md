# Design system use, styling and forms

Marks: **FACT** = read on the linked page or measured; **JUDGMENT** = mine. "Trial" = I copied the web sources into the scratchpad, installed the plugins there and ran them. Nothing in the repository was changed. Pages were read through a summarizing fetcher, so check wording before quoting a source in a rule.

**State today (measured, design system excluded).** Styling is in good condition: no raw palette class, no conflicting class, 6 arbitrary size or grid values, 3 raw controls (2 `<button>`, 1 `<select>`, all in `story-workbench`). What is weak is the layer _above_ primitives (page, title, link, loading, failure) and _forms_. So: add a few missing shared components and turn on lint. Do not rebuild anything.

## 1. Findings, by value

### 1.1 Build `Field` on Base UI's `Field`, so label, help and error are linked automatically

- **Why.** Our `Field` is a plain `div role="group"`; DS-33 makes each caller link help and error with `aria-describedby`. The main consumer forgot: `DraftField` in `packages/web/admin/src/components/allowance-draft.tsx` shows a description and an error with no `aria-describedby`, so a screen reader on the input does not hear why it is invalid.
- **FACT (run against the installed 1.9.0).** `Field.Root invalid` + `Field.Label` + `Input` + `Field.Description` + `Field.Error match` rendered `for`/`id`, `aria-labelledby`, `aria-invalid="true"` and `aria-describedby="<help> <error>"` with no caller ids. A native textarea through `Field.Control render` was linked too. Our `Input` already is Base UI's, so it joins by itself; our `Textarea` is native and must go through `Field.Control`.

```tsx
// today: 4 facts to keep in step       // target
<Field data-invalid={bad}>              <Field invalid={bad}>
  <FieldLabel htmlFor={id}>…              <FieldLabel>Reason</FieldLabel>
  <Input id={id} aria-invalid={bad}       <Input … />
     aria-describedby={…forgotten}/>      <FieldDescription>…</FieldDescription>
  {bad && <FieldError>…}                  <FieldError match={bad}>Enter a reason.</FieldError>
</Field>                                </Field>
```

- **Not when:** a control has no visible label (then `aria-label`). shadcn's own Field uses manual wiring, so this is a deliberate local difference; React Hook Form supports it (Base UI documents it).
- **Rule today:** says only "`label` for every input"; DS-33 contradicts this, so it is a requirements change. **Enforce:** a browser test on `Field` (`toHaveAccessibleDescription`, `toBeInvalid`), and "every control sits in a `Field`" by review.
- Sources: https://base-ui.com/react/handbook/forms, https://base-ui.com/react/components/field, https://ui.shadcn.com/docs/components/base/field

### 1.2 Give each repeated screen part one shared component: `Page`, `PageHeader`, `TextLink`, `ButtonLink`, `ReadFailure`, `Loading`

- **Why.** 16 frame strings, two title sizes, 17 files with hand-made links and four `ReadFailure`s are the same decision taken many times. Tailwind's order for duplication is: loop, then a component, then custom CSS (FACT). TkDodo: "Provide patterns, not just primitives".
- **Decisions (JUDGMENT):**
  - `Page width="prose|form|wide|full"`: owns `<main>`, centering, padding and vertical rhythm. `loading.tsx` uses the same `Page`, which removes a source of layout shift.
  - `PageHeader title actions?`: owns the one `h1`.
  - `TextLink`, `ButtonLink`: take `render={<Link href=… />}`, because the package may not import Next.
  - `ReadFailure title description? onRetry retrying` and `Loading label`: product-neutral; the wording stays with the caller.
  - **No `Text`, `Heading`, `Stack` or `Box`.** Large systems do have them (Primer `Stack`), but Tailwind's `gap-*` and `text-*` already do that job here.
- **ButtonLink trap (FACT).** shadcn and Base UI both say not to write `<Button render={<a/>} nativeButton={false}>`: it puts `role="button"` on a link. shadcn's answer is the `buttonVariants` function, but ours comes from a `'use client'` file and cannot be called in a Server Component. A `ButtonLink` component solves both.
- **Rule today:** contradicts this. "Do not add a shared wrapper around that HTML" and the anti-pattern "a shared wrapper around a heading, paragraph, link or list" are why 17 files style links by hand. Change to: _no wrapper that adds nothing; a repeated look (page frame, page title, link) has one component._
- **Enforce:** forbid `<main>` and `<h1>` in `screens/**` (1.4); review for the rest.
- Sources: https://tailwindcss.com/docs/styling-with-utility-classes, https://ui.shadcn.com/docs/components/base/button, https://base-ui.com/react/components/button, https://tkdodo.eu/blog/designing-design-systems, https://primer.style/product/components/stack/

### 1.3 Remove Tailwind's default palette from the theme

- **Convention.** Put `--color-*: initial;` first in `@theme`. `bg-red-500` and `bg-white` then do not exist.
- **Trial.** The current source compiles with no newly unknown class, and `no-unknown-classes` reported `bg-red-500` and `bg-white` in a probe. One CSS line replaces a list of forbidden colors.
- **Rule today:** "use semantic … roles, not raw palettes", unenforced. **Enforce:** the theme plus `better-tailwindcss/no-unknown-classes`.
- Source: https://tailwindcss.com/docs/theme

### 1.4 Turn on class linting and sorting

- **Class order:** `prettier-plugin-tailwindcss` 0.8.1 (official; Prettier 3; loaded last), with `tailwindStylesheet` set to the host CSS and `tailwindFunctions: ["cn","cva","mergeClassName"]`. Trial: 26 files change, 20 of them in the design system.
- **Correctness:** `eslint-plugin-better-tailwindcss` 4.12.0 (peers: ESLint 7 to 10, Tailwind 3.3+ or 4.1.17+), with `entryPoint` set to the host CSS. Trial on ESLint 10.10, about 8 seconds together with `@shadcn/lint`:

| Rule                                               | Consumers                                     | Design system             | Verdict                                                       |
| -------------------------------------------------- | --------------------------------------------- | ------------------------- | ------------------------------------------------------------- |
| `no-conflicting-classes`                           | 0                                             | 0                         | error                                                         |
| `no-unknown-classes`                               | 0                                             | 5 (`cn-*` marker classes) | error, ignore `^cn-`                                          |
| `no-deprecated-classes`                            | 1                                             | 0                         | error                                                         |
| `no-duplicate-classes`                             | 0                                             | 0                         | error                                                         |
| `enforce-canonical-classes`                        | 18                                            | 13                        | error, autofix (`[overflow-wrap:anywhere]` → `wrap-anywhere`) |
| `enforce-consistent-class-order`, `…line-wrapping` |                                               |                           | **off**: Prettier owns format                                 |
| `no-restricted-classes`                            | 0 for color/size/spacing/radius/z in brackets | 22                        | error in consumers only                                       |

- **Arbitrary values:** forbid brackets for color, type, spacing, radius, z-index and duration; allow them for grid templates and `dvh` sizes. Tailwind itself presents complex grids as a proper use. A blanket ban (`@shadcn/lint` `no-arbitrary-values`: 16 consumer hits, many legitimate) is too strict.
- **`@shadcn/lint` 0.2.5: not now.** Created September 2026 and still 0.x. Its `no-restyle` is the only ready rule I found for 1.5 (10 consumer hits, 7 read, all plausible). Reconsider at 1.0.
- **Raw controls:** forbid `button`, `input`, `textarea`, `select` and `label` in feature `.tsx`. Atlassian ships the same policy as recommended rules. Use core `no-restricted-syntax` with `JSXOpeningElement[name.name=/^(button|input|textarea|select|label)$/]`. **Trap:** in flat config a later `no-restricted-syntax` _replaces_ the earlier one, and this repo sets it in five blocks; share one constant.
- Also map our components for `jsx-a11y-x` (`settings['jsx-a11y-x'].components: { Button:'button', Input:'input', … }`; key read in the installed plugin). Our config has none, so `<Button>` and `<Input>` are not checked as elements.
- Sources: https://github.com/tailwindlabs/prettier-plugin-tailwindcss, https://github.com/schoero/eslint-plugin-better-tailwindcss, https://raw.githubusercontent.com/shadcn-ui/lint/main/README.md, https://unpkg.com/@atlaskit/eslint-plugin-design-system@16.22.1/README.md

### 1.5 `className` on a design-system component places it; a variant changes its look

- **Convention.** Consumers may pass layout classes (width, margin, grid position). Color, type, padding, height, radius and border come from a variant.
- **Evidence of need.** `h-auto min-h-11 py-2 whitespace-normal` or a near copy sits on `Button` in five files (sign-in, sign-out, picker dialog, paid button, choice list). That is one missing variant: a wrapping button (`size="wrap"`, `"touch"`).
- **FACT.** Tailwind says component libraries should expose props instead of letting consumers add conflicting classes. TkDodo: few props, avoid booleans, enforce by types and lint, allow escape hatches. GitHub's Primer removed its `sx` style prop, though mainly for performance.
- **Component API rule:** variants are named unions through `cva`, never several booleans; props extend `React.ComponentProps<'x'>` or the primitive's `Props`; spread the rest; `ref` is an ordinary prop (no `forwardRef`); a `data-slot` on every part; parents style parts through `data-slot`, states through `data-*`/`aria-*`; replace the element through `render`.
- **Rule today:** "accept `className` … where composition makes sense" is too vague. **Enforce:** review now.

### 1.6 A pending button keeps focus

- **FACT.** Base UI: for a loading button set `disabled` **and** `focusableWhenDisabled`, so focus stays. A natively disabled button loses it. No code uses the prop; instead `use-account-action.ts` contains a hand-written focus-return hook of roughly 60 lines.
- **Convention.** Add `pending` to `Button`: sets `disabled` + `focusableWhenDisabled`, shows a Spinner, ignores presses. Changing text inside a focused button is not reliably announced, so keep a separate `role="status"`.
- This reverses the file list ("a pending state, which the caller shows"). JUDGMENT: every command button needs it, and it probably deletes the focus effect (check its tests first).
- The button is feedback, not the guarantee: double-send protection stays in the command id and server. **Enforce:** component test (focus kept, second press ignored).
- Source: https://base-ui.com/react/components/button

### 1.7 Do not disable submit because the form is incomplete

- **Convention.** Leave submit enabled; on submit show each error at its field and focus the first. Disable only while sending or when the action is truly unavailable (and say why).
- **Why.** GOV.UK: disabled buttons have poor contrast and confuse, avoid if possible. Adrian Roselli: do not disable submit. Today New story, Set limit and Freeze all use `disabled={!ready}`; New story and Freeze do not say what is missing.
- **When to validate.** Sources differ: GOV.UK says only on submit, not on leaving a field; React Hook Form defaults to `onSubmit`, then re-validates on change. **Choose the RHF default**: silent until submit, then live correction. Exception: a character counter may warn while typing.
- **Error summary:** GOV.UK always shows one. JUDGMENT: our forms have 1 to 5 fields on one screen, so focus on the first invalid field is enough; add a summary when a form exceeds a screen.
- **Rule today:** misses it. **Enforce:** component test per form: submit empty → field invalid, described and focused.
- Sources: https://design-system.service.gov.uk/components/button/, https://design-system.service.gov.uk/patterns/validation/, https://adrianroselli.com/2024/02/dont-disable-form-controls.html, https://react-hook-form.com/docs/useform

### 1.8 Choose the form tool by one question

| Form                                                   | Tool                                                                   |
| ------------------------------------------------------ | ---------------------------------------------------------------------- |
| 1 to 3 fields, client command                          | controlled `useState`, one zod `safeParse` on submit, `useMutation`    |
| Several dependent fields, field arrays, dirty tracking | React Hook Form + `zodResolver` (7.94 / resolvers 7.0, zod 4 accepted) |
| Posts to a Server Action                               | `<form action>` + `useActionState`                                     |

- **The present default is wrong for this stack.** The rule says `<form action>` + `useActionState` "for simple forms"; the code uses it zero times, rightly. Commands go to a separate API through TanStack Query, which already owns pending and error. **FACT:** after an action that does not throw, _including one that returns a validation error_, React resets uncontrolled fields, which would erase a typed story prompt.
- **RHF or TanStack Form:** stay with RHF. shadcn documents both without preferring one; comparisons still name RHF the default, and secondary sources report TanStack Form v2 in alpha. No form here needs a library yet.
- With RHF use `useWatch`, not `watch` (React lists `watch` as incompatible with the compiler).
- **Server errors:** map a refusal that names a field to that field (`setError('amount', …)` or `<Field invalid>`), everything else to one form-level `Alert` (`root.serverError`). Never clear input after a failure.
- **Attributes:** real `<form onSubmit>`, `type="submit"`, `name`, `autoComplete`, `inputMode`; add `noValidate` when we show our own errors, otherwise `required` opens the browser's bubble first.
- Sources: https://react.dev/reference/react-dom/components/form, https://ui.shadcn.com/docs/forms, https://react-hook-form.com/docs/useform/seterror, https://react.dev/reference/eslint-plugin-react-hooks/lints/incompatible-library

### 1.9 Use live regions correctly

- **FACT.** `role="status"` is for results and progress, `role="alert"` for errors and warnings; the container must have its role _before_ the message arrives (ARIA22).
- Permanent content is not a status: "No Usage account yet." with `role="status"` (admin has several) should be `Empty` or plain text. `Loading` mounted together with its text may not be announced; where it matters, keep one mounted region and change its text, as `StartControl` does correctly.
- `aria-label` on a `<p role="status">` with the same visible text (library `Loading`) is redundant.
- **Convention:** raw `role="alert"|"status"` belongs in shared components only. **Rule today:** says to announce, not how. **Enforce:** `no-restricted-syntax` on the attribute in features once `ReadFailure`, `Loading` and an inline message exist.
- Sources: https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html, https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA22

### 1.10 Loading, empty and failure

- Under 1 s show nothing; 1 to 3 s indeterminate; over 10 s progress plus background work (Primer).
- Skeleton for a region of known shape, sized like the content; Spinner inside a control; text for a long generation. One announcement per group, not per bar.
- A failed background refresh keeps the old content and adds a notice.
- **Rule today:** names four states but not when, size or announcement. Source: https://primer.style/product/ui-patterns/loading/

### 1.11 No toasts: say it where it happened

- **FACT.** Primer: toasts "pose significant accessibility concerns and are not recommended". shadcn did add a Base UI Toast in July 2026, so practice is divided.
- **Convention.** Inline message beside the control; `Alert` at the top of the section for section-wide news. Never a toast for an error, money or an unknown outcome. This closes the "we have no toast" gap: do not add one.
- **Rule today:** misses it. Sources: https://primer.style/accessibility/toasts/, https://primer.style/product/ui-patterns/notification-messaging/

### 1.12 Confirm only what is serious; name the action

- **FACT (NN/g).** Confirm destructive or costly actions, not routine ones; prefer undo; say the consequence; label buttons with the outcome, not Yes/No; no default "Yes".
- `AlertDialog` for a question, `Dialog` for a task with input (Freeze with its reason is right). A paid turn is routine, so an explicit button is enough. The trigger is quiet; only the final button is destructive.
- Source: https://www.nngroup.com/articles/confirmation-dialog/

### 1.13 Protect long text a person typed

- The product promises drafts of a Story Prompt (`docs/product/experience/story-creation.md`), but `use-start-draft.ts` holds the premise only in `useState`: a reload loses it. The most valuable form gap for the user.
- **Order:** save the draft (server, per product); only where that is impossible, warn. `beforeunload` only while dirty; unreliable on mobile, where MDN recommends saving on `visibilitychange`. In-app links are stopped with `Link`'s `onNavigate`; I found no documented Next way to block Back.
- Sources: https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event, https://nextjs.org/docs/app/api-reference/components/link

### 1.14 Tokens: two tiers, and only where a decision exists

- Primitive → semantic → utility is the usual model; Tailwind expresses it as `:root` values plus `@theme inline`, which we do. Keep the direct hex values; a separate primitive tier earns nothing with one brand.
- Spacing: Tailwind's scale as is. Z-index has no theme namespace: features use none, overlays keep `z-50` in portals. Motion: `--ease-*` and `--animate-*` exist; add one only when two components share it.
- **Type roles:** put them in components (`PageHeader`) or `@utility type-title`. **Do not** add `--text-title`. Tested: `cn('text-title','text-muted-foreground')` silently drops `text-title`, because the merger takes it for a color (`cn/config` can fix it, at the cost of more machinery).

### 1.15 Reading surface: one owner for passage text

- **FACT.** WCAG 1.4.8 (AAA, so advice): at most 80 characters, line spacing 1.5, paragraph spacing 1.5 times that, not justified. `max-w-prose` (65ch) with `leading-relaxed` is within the first two.
- Passage styles sit in `passage.tsx`, journal and publication separately. Give story text one component. shadcn's **Typeset** (July 2026: one CSS file, size/leading/flow variables, built for streamed text) is worth copying _when passages render markdown_; plain `whitespace-pre-wrap` text does not need it.
- `text-balance` on headings only (browsers cap it at 6 to 10 lines); `text-pretty` on finished passages, not while text streams (my inference: it is slower and may re-wrap).
- `dvh` for dialogs and full-height layouts, `svh` when jumping would annoy. The keyboard does not change either. Safe-area insets matter only with `viewport-fit=cover`; I found no viewport setting in the root layout.
- Sources: https://www.w3.org/WAI/WCAG22/Understanding/visual-presentation.html, https://ui.shadcn.com/docs/typeset, https://developer.mozilla.org/en-US/docs/Web/CSS/text-wrap, https://web.dev/blog/viewport-units

### 1.16 Smaller conventions

- **Long class strings:** fine inside a primitive. In a feature, a string used twice becomes a component; `TEXT_LINK` in `text-link.styles.ts` should become `TextLink`. `@apply` only for third-party markup.
- **Container queries** for a component used at several widths, breakpoints for pages (https://tailwindcss.com/docs/responsive-design).
- **Icons:** current Lucide hides icons from screen readers by default; I found no `aria-hidden` in our installed 0.474.0 (1.96.0 is out), so keep writing it until the upgrade. The name goes on the button.
- **Lists:** Tailwind removes bullets, and VoiceOver then stops announcing a list; add `role="list"` where the count matters (https://tailwindcss.com/docs/preflight).
- **Dark mode:** the current approach (tokens, server-rendered root attribute) is right; keep it.

### 1.17 Storybook

- Stay on CSF 3 until the Storybook 11 upgrade. Version 11 recommends CSF 4 (`preview.meta().story()`); CSF 3 still works and `npx storybook automigrate csf-factories` converts. `.test()` is still experimental.
- Prefer `args` over `render` (Storybook's advice). The Button "Pending" story is only a disabled button with the word "Pending": a story must show the real state.
- New shared parts (1.2) need stories: failure with and without retry, retrying, long title at 320 px. Local screenshots in a pinned image are sound; the paid Chromatic service is not needed.
- Sources: https://storybook.js.org/docs/releases/migration-guide, https://storybook.js.org/docs/api/csf/csf-next

### 1.18 Measure adoption by lint

Raw controls, raw `<main>`/`<h1>`, raw live roles and unknown classes at zero _is_ the measure. No separate tool.

## 2. Wrong, outdated or vague in the current rule

1. "native `<form action>` + `useActionState` for simple forms": does not fit a separate API (1.8).
2. "a shared wrapper around a heading, paragraph, link or list" as an anti-pattern: causes the duplication (1.2).
3. "accept `className` … where it makes sense": no limit on visual overrides (1.5).
4. DS-33 and the Button row of the file list: caller-made wiring and pending state (1.1, 1.6).
5. "async status announced": no word on when, or on the container existing first (1.9).
6. "Every one of the four states … skeleton or loading": no threshold, size or shared component (1.10).
7. The styling bullets mix provenance, hashes, build setup and daily conventions in very long paragraphs. Split "how to style a feature" (about ten short bullets) from "how to maintain the design system".
8. "Enforcement notes" says the React Hooks rules apply to `apps/web` and `packages/web/authn`; `eslint.config.mjs` applies them to all of `packages/web/*`. Stale.

## 3. Not asked, but matters

- **Upstream updates.** Copied shadcn components do not update themselves; Base UI (1.9 → 1.10) and Lucide are behind. Name an owner and a rhythm for reviewing upstream changes.
- **Text wrapping in buttons.** The base `whitespace-nowrap` is why consumers override; story choices are long text, so the wrapping variant is a real product need (and DS-35).
- **Target size.** The default button is 32 px high, sign-in uses 44 px. WCAG AA needs 24 px. Decide once for touch screens.
- **Wording standard.** "could not be read right now", "This may be temporary", "is not available" are four voices for one event. One short copy guide for errors, buttons and pending text.
- **Redundant entry (WCAG 3.3.7, A):** never ask again for what was typed after a refusal.

**Suggested order:** (1) lint, Prettier plugin and palette reset; (2) `Field`, Button `pending` and wrap variant; (3) `Page`, `PageHeader`, links, `ReadFailure`, `Loading`, then forbid the raw forms; (4) form behavior screen by screen; (5) prompt draft.

**Not verified:** `eslint-plugin-storybook` and Atlassian's own site (empty page); React Compiler support of RHF beyond `watch`; TanStack Form v2 status (secondary sources only); Storybook 11 release notes themselves (migration guide only).
