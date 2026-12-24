# @offscreen/design-system

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md). Source files: [its file list](REQUIREMENTS.md#files).

Source-owned UI primitives for the web host, styled with Tailwind utility classes and the theme tokens in `theme.css`. Button and Card are shadcn Base Nova adaptations (MIT, see `LICENSE.shadcn`). The other families are adapted from the same public Base Nova items at `https://ui.shadcn.com/r/styles/base-nova/<name>.json`. The captured JSON hashes are separator `3ad65962485f464592201cb90017b3d52a5c9fe272ce41ee049485b4c42e0d76`, input `bbad1bba130ac9750a61844eeb8f043e8a710846e07689fa85398b80a46c2741`, textarea `8f01f6bc4ee556263bae7644e8b527022fa77ff203f33a258bb47142ef7d9c81`, label `89b01e14fd39dceece9fa421e71e78ea83286bd43a2ca1c2f55d2e8d3958fff2`, field `586110f5563cbb5dc0929207ee34361f1349cf2f816465799c60b98821e4cedc`, select `425e9b0a28b72617f18fabd75384050113295b88e7ba01c35bede2c72bd5d476`, combobox `d4b9231b00428269f6fa42bf3e26714f15c69245f35b62d1bbae6d1a4853d314`, input-group `acf9c5497a6c844dee87fbd4afefb6cd8be9ce50d050d14d58a340d955e517a1`, tabs `b4552a0329dd9a6e2bfaf03405c133874df5a4930c7bb3dd84c9ab5c45b89402`, dialog `40fc321d25eb9590d07db54b00d9bc1a74274a549aa06d5915a34ba302ed8b94`, and table `054c89df40058a96723c9ed8cde6308e738f3a303fd19301ce94ade032306b60`. Local adaptations are relative imports, Lucide icons in place of registry icon placeholders, Base UI `className` state callbacks, server-compatible Table, and caller-supplied Combobox disclosure, clear, and chip-remove labels. `buttonVariants`, `tabsListVariants`, and `useComboboxAnchor` are not root exports. Icons come from `lucide-react` 0.474.0 (ISC). `tw-animate-css` 1.4.0 is build-only CSS, not a runtime component import.

The captured hashes of the second set are Checkbox `e6df7b595f25a7ee97c3fb94e0ddc35998f74c98b990d3030e485905ec677178`, Radio Group `874b30662ba338d06362491b663cae9198281a4bc385b6be6425f2de442384d7`, Switch `1f22350ccbf358a3aa198305c41d91e146abc0a7d5b18a9a23488b8d6b264ab4`, Badge `ccc20021cdcbf0fb23c0d4d28f1da4adde8e51ba59f4b11dd2722ed97a5ee3a4`, Alert `0799cfc29a481568f6e9b48e96518a446032350dec576bfe31b7f67b4b262028`, Progress `359e72beff723311ec2e4d5154a0f80dedd253bd6b16959a4db0773714ceab52`, Spinner `d949d0b91ff34620eecf2bb359536fd3e6942b518dc0a396b77fd02a90661b61`, Skeleton `85692a09912f518ffd64c540dfcf098fe748a807baf288c107cf8126496cf886`, and Empty `e89ffe0fc2969956f6e1d601bd3f00b068600ac08e31590f65344e79ff242230`. Alert does not set a live role by itself. `badgeVariants` is not a root export.

The captured hashes of the third set are Breadcrumb `5e7a33d921824d659494dc90411393cdf795c0ad5c94631da5c2883924623350`, Dropdown Menu `335c59dba30145f434a9cc9ccb0438a3c5e2afe857fc11b029de1ecb415224d7`, Collapsible `74f78cd88a30185243847968977cf1de9ffbf576547f2ec1f14b5ef55505b90d`, Pagination `d2c45af4aaf4a676f420c673f337e8ba89dc7db75bf9fa11143f8a947f3a7f42`, Alert Dialog `974543244faee02eb4ea40264b7e0bbda2b01c3f2c369de965d2ac771c57a8af`, Popover `ba5fe84f353f6c0fd2133a2ab893f5e8861fc60dc4dea548a7ec875acaa37b2c`, Sheet `72b36d92af7fcbc9bd2d1d4ef0cbc65f4fc8178f7bb2bedaf657460f15011cf4`, Tooltip `2f55867faecee2d3616cfd8c6a80b538909a21e62fdfa2788b1ead56093e5395`, and Scroll Area `be6cdcfbf02a2fa091ec92cb2bc34e35b8a4e4b3a2d041973cfcd68396e6da1d`. Pagination links stay real hrefs. An alert-dialog action is not domain authorization.

Action Button, Button Link, Text Link, Page, Loading, Read Failure, First Read, Next Page, Defect Notice and Local Time are written here and have no registry source. Local changes to Button are the `pending` prop, the `touch` and `choice` sizes, and disabled styles read from `data-disabled` as well as `disabled`, because a pending button carries no native `disabled`. The Table's container is a named region with a stop for Tab while it scrolls (DS-51). Field is built on Base UI's Field, which links the parts; the registry's version leaves that to the caller. Its label holds the look of the registry's `label`, and its `fieldset`, legend, group, content and separator parts are left out.

## Source-owned shared stylesheet

`src/styles/shadcn.css` is a verbatim copy of the `shadcn/tailwind.css` export of `shadcn` 4.24.1 (SHA-256 `4c371f7a1ff5d219ae2f7ff28bd256b4346fd546fe46fbae22092e57db2f0fae`, MIT, see `LICENSE.shadcn`), following upstream's [eject convention](https://ui.shadcn.com/docs/changelog/2026-05-shadcn-eject). The `shadcn` package is not a dependency. `theme.css` imports the file, so hosts import only the theme. It is excluded from Prettier to keep the bytes verifiable. To update it, copy the same export from a deliberately chosen exact version, record the new version and hash here, and compare compiled CSS before and after; do not edit it locally.

## Public contract

The requirements of every family are in [REQUIREMENTS.md](REQUIREMENTS.md#required-behavior). This table names each exported family and the [WAI-ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/patterns/) pattern it implements (DS-20); a family without a pattern renders native semantic HTML.

| Family                              | Pattern or native element                                                                  | Rendering |
| ----------------------------------- | ------------------------------------------------------------------------------------------ | --------- |
| Button                              | [Button](https://www.w3.org/WAI/ARIA/apg/patterns/button/) (native `button`)               | client    |
| Action Button | native `button`, with `status` and `alert` roles | client |
| Button Link, Text Link              | [Link](https://www.w3.org/WAI/ARIA/apg/patterns/link/) (native `a`)                        | client    |
| Page                                | native `main`, and `header` with `h1`                                                      | server    |
| Loading                             | native `status` role                                                                       | server    |
| Next Page | native `button`, with `status` and `alert` roles | client |
| Read Failure, First Read, Defect Notice                        | native `alert` role                                                                        | client    |
| Local Time                          | native `time`                                                                              | client    |
| Card, Skeleton, Empty               | native HTML                                                                                | server    |
| Separator, Badge                    | native HTML                                                                                | client    |
| Table                               | native `table`                                                                             | client    |
| Alert                               | native HTML; caller sets the live role                                                     | server    |
| Breadcrumb                          | [Breadcrumb](https://www.w3.org/WAI/ARIA/apg/patterns/breadcrumb/)                         | client    |
| Pagination                          | native `nav` with links                                                                    | client    |
| Input, Input Group, Textarea, Field | native form controls                                                                       | client    |
| Checkbox                            | [Checkbox](https://www.w3.org/WAI/ARIA/apg/patterns/checkbox/)                             | client    |
| Radio Group                         | [Radio Group](https://www.w3.org/WAI/ARIA/apg/patterns/radio/)                             | client    |
| Switch                              | [Switch](https://www.w3.org/WAI/ARIA/apg/patterns/switch/)                                 | client    |
| Select                              | [Listbox](https://www.w3.org/WAI/ARIA/apg/patterns/listbox/) (select-only combobox)        | client    |
| Combobox                            | [Combobox](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/)                             | client    |
| Tabs                                | [Tabs](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/)                                     | client    |
| Dialog, Sheet                       | [Dialog (modal)](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)                   | client    |
| Alert Dialog                        | [Alert Dialog](https://www.w3.org/WAI/ARIA/apg/patterns/alertdialog/)                      | client    |
| Dropdown Menu                       | [Menu Button](https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/)                       | client    |
| Popover                             | [Disclosure](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/) with a non-modal dialog | client    |
| Collapsible                         | [Disclosure](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/)                         | client    |
| Tooltip                             | [Tooltip](https://www.w3.org/WAI/ARIA/apg/patterns/tooltip/)                               | client    |
| Progress                            | native `progressbar` role                                                                  | client    |
| Spinner                             | native `status` role                                                                       | server    |
| Scroll Area                         | native scroll container                                                                    | client    |
| Resizable                           | [Window Splitter](https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/)                | client    |

Usage notes: pass `Select` its `items` (value to label) so `SelectValue` shows the label, and `Combobox` its `items` with `itemToStringLabel`. `DropdownMenuLabel` goes inside `DropdownMenuGroup`. A control in a `Field` that needs an identifier of its own takes `id` on the part that has the focus: `SelectTrigger`, `ComboboxInput`. `ComboboxInput` styles its group through `groupClassName`. `ButtonLink`, `TextLink` and `PaginationLink` take the host's link as `render={<Link href="/stories" />}`.

`@offscreen/design-system/theme.css` is imported once by the host Tailwind entry (`apps/web/app/globals.css`).

```sh
pnpm --filter @offscreen/design-system typecheck
pnpm test:unit --filter=@offscreen/design-system               # unit tests (happy-dom)
pnpm test:integration --filter=@offscreen/design-system       # browser tests and every story under axe, light and dark (Chromium)
pnpm --filter @offscreen/design-system screenshots:update # remake those screenshots after an intended visual change
```

`test:integration` needs Chromium once: `pnpm --filter @offscreen/design-system exec playwright install chromium`. Screenshots are compared only with `DS_VISUAL=1` and inside the pinned `mcr.microsoft.com/playwright:v1.65.2-noble` image, because font rendering differs between machines; CI runs the same image. Review changed screenshots in the diff like any other change.

## Display settings interface

The host renders the participant's settings onto `<html>` in the server response (DS-8). The theme honors these attributes; the host does not render them yet.

| Setting      | Root attribute                 | Values                          | Absent                          |
| ------------ | ------------------------------ | ------------------------------- | ------------------------------- |
| Color scheme | `data-theme`                   | `light`, `dark`                 | follow `prefers-color-scheme`   |
| Contrast     | `data-contrast`                | `more`                          | follow `prefers-contrast`       |
| Motion       | `data-motion`                  | `reduce`                        | follow `prefers-reduced-motion` |
| Art          | `data-art`                     | `off`                           | art shown                       |
| Text size    | inline `font-size` on `<html>` | a percentage, `100%` by default | `100%`                          |

Decorative scenery that `data-art="off"` removes carries `data-scenery`.

## Visual language

Storyhand is one stable reading and choosing surface whose atmosphere may change with the story. Whatever the world (a harbor, a cave, a ship, a galaxy), a participant recognizes the same reading roles, controls, statuses and navigation. What the product must do for readers is in the [reading and choosing experience](../../../docs/product/experience/reading-and-choosing.md) and the [accessibility policy](../../../docs/product/policies/accessibility.md); this section is how the interface looks while doing it. The final art direction is not selected.

- **One foundation.** Typography, spacing, focus, disabled and pending controls, panels, menus, notifications and motion share one deliberate identity across every surface. A one-off that contradicts the rest is a design failure.
- **Layers.** The participant's preferences outrank the platform, which outranks a story's identity, which outranks a scene's appearance, which outranks passage accents ([DS-40](REQUIREMENTS.md#invariants)). A story's identity is persistent and does not drift between passages; a scene's appearance is tied to its passage, and a quiet scene may carry none. What an appearance may change is bounded by [DS-15 and DS-16](REQUIREMENTS.md#required-behavior).
- **No generated layout.** The Storyteller never authors HTML, layout or commands. A dramatic scene does not bring huge headers, glowing borders or a HUD; a few intentional details beat everything competing for attention.
- **Components serve jobs.** A component is built when a surface needs it: the reading surface, the passage text, the option group, navigation between the current passage, the journal and stories, the read-only past passage, system feedback (waiting, accepted, blocked, uncertain, failed, recovered: never by color or animation alone), scene media, and ordinary forms.
- **Specimens across atmospheres.** Beyond the per-family stories ([DS-36](REQUIREMENTS.md#required-behavior)), the same passage and options are shown across contrasting atmospheres (an ordinary life, a dark cave, a spacecraft, an abstract nonhuman story, no art) to judge that roles, options and behavior stay the same in each.

## Import boundary enforcement

`pnpm lint:deps` (dependency-cruiser) checks the resolved import graph of `src/**`: `design-system-leaf` refuses any workspace, app, Next or auth import, `browser-no-server` refuses Node built-ins and server libraries, and `no-cross-package-relative` refuses a relative import that escapes the package. Dynamic imports with a computed specifier are refused by ESLint.

## Known gaps

- The host does not store or render the display settings yet (DS-8): [AN-54](../../platform/authn/REQUIREMENTS.md) and [WEB-50](../../../apps/web/REQUIREMENTS.md).
- The keyboard focus of the Resizable handle and of the Scroll Area viewport is a ring of another width, not the 2 px outline (DS-22), and the handle's pointer target is 4 px wide (DS-23).
- Checkbox, Radio Group, Switch, Input and Textarea have no hover state (DS-24).
- The close control of Dialog and Sheet is always named "Close" instead of taking its name from the caller (DS-27).
- The current item of Breadcrumb is exposed as a disabled link (DS-30).
- Pressing an addon of Input Group focuses an input but never a textarea.
- The title, description, action and footer parts of Card are not exported and nothing uses them.
