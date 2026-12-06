# @offscreen/design-system

Source-owned UI primitives for the web host, styled with Tailwind utility classes and the theme tokens in `theme.css`. Button and Card keep the UI-D01-01 shadcn Base Nova adaptations (MIT, see `LICENSE.shadcn`). UI-D01-02 adds the eleven families below from the same public Base Nova items at `https://ui.shadcn.com/r/styles/base-nova/<name>.json`. The captured JSON hashes are separator `3ad65962485f464592201cb90017b3d52a5c9fe272ce41ee049485b4c42e0d76`, input `bbad1bba130ac9750a61844eeb8f043e8a710846e07689fa85398b80a46c2741`, textarea `8f01f6bc4ee556263bae7644e8b527022fa77ff203f33a258bb47142ef7d9c81`, label `89b01e14fd39dceece9fa421e71e78ea83286bd43a2ca1c2f55d2e8d3958fff2`, field `586110f5563cbb5dc0929207ee34361f1349cf2f816465799c60b98821e4cedc`, select `425e9b0a28b72617f18fabd75384050113295b88e7ba01c35bede2c72bd5d476`, combobox `d4b9231b00428269f6fa42bf3e26714f15c69245f35b62d1bbae6d1a4853d314`, input-group `acf9c5497a6c844dee87fbd4afefb6cd8be9ce50d050d14d58a340d955e517a1`, tabs `b4552a0329dd9a6e2bfaf03405c133874df5a4930c7bb3dd84c9ab5c45b89402`, dialog `40fc321d25eb9590d07db54b00d9bc1a74274a549aa06d5915a34ba302ed8b94`, and table `054c89df40058a96723c9ed8cde6308e738f3a303fd19301ce94ade032306b60`. Local adaptations are relative imports, Lucide icons in place of registry icon placeholders, Base UI `className` state callbacks, server-compatible Table and Label, and caller-supplied Combobox disclosure, clear, and chip-remove labels. `buttonVariants`, `tabsListVariants`, and `useComboboxAnchor` are not root exports. Icons come from `lucide-react` 0.474.0 (ISC). `tw-animate-css` 1.4.0 and `shadcn` 4.24.1 are build-only CSS closure, not runtime component imports.

UI-D01-03 adds Checkbox `e6df7b595f25a7ee97c3fb94e0ddc35998f74c98b990d3030e485905ec677178`, Radio Group `874b30662ba338d06362491b663cae9198281a4bc385b6be6425f2de442384d7`, Switch `1f22350ccbf358a3aa198305c41d91e146abc0a7d5b18a9a23488b8d6b264ab4`, Badge `ccc20021cdcbf0fb23c0d4d28f1da4adde8e51ba59f4b11dd2722ed97a5ee3a4`, Alert `0799cfc29a481568f6e9b48e96518a446032350dec576bfe31b7f67b4b262028`, Progress `359e72beff723311ec2e4d5154a0f80dedd253bd6b16959a4db0773714ceab52`, Spinner `d949d0b91ff34620eecf2bb359536fd3e6942b518dc0a396b77fd02a90661b61`, Skeleton `85692a09912f518ffd64c540dfcf098fe748a807baf288c107cf8126496cf886`, and Empty `e89ffe0fc2969956f6e1d601bd3f00b068600ac08e31590f65344e79ff242230`. Alert does not set a live role by itself. `badgeVariants` is not a root export.

- `@offscreen/design-system` exports `Button`, `Card`, `CardHeader`, `CardContent`, and the named parts of Separator, Input, Textarea, Label, Field, Select, Combobox, Input Group, Tabs, Dialog, Table, Checkbox, Radio Group, Switch, Badge, Alert, Progress, Spinner, Skeleton, and Empty.
- `@offscreen/design-system/theme.css` is imported by the host Tailwind entry. Light tokens remain the E1 palette, with paired popover, destructive, success, warning, and info roles. Dark follows `prefers-color-scheme`.
- JIT workspace package: no build step; consumers transpile it.
- No Next, data access or product logic.

```sh
pnpm --filter @offscreen/design-system typecheck
pnpm --filter @offscreen/design-system test
```

## Import boundary enforcement

`pnpm lint:web` applies a strict `no-restricted-imports` block to `src/**`: no `@offscreen/*`, `@/`, `next`, `better-auth`, server-only or Node built-in specifiers. Known limitation (UI-D01-01 M04): a direct relative import that escapes the package, such as `../../authn/src/sign-in-screen`, is not matched by that block, and static lint does not cover dynamic or transitive imports. Explicit package dependencies and public exports remain the boundary; a focused relative-import negative is deferred to the next selected lint change.
