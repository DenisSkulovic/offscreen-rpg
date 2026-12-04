# @offscreen/design-system

Source-owned UI primitives for the web host: Base UI `Button` and a `Card`, styled with Tailwind utility classes and the theme tokens in `theme.css`. Button and Card are copied from the shadcn Base Nova registry (MIT, see `LICENSE.shadcn`) with the adaptations recorded in the UI-D01-01 design; they are ordinary source, not generated output.

- `@offscreen/design-system` exports `Button`, `Card`, `CardHeader`, `CardContent`.
- `@offscreen/design-system/theme.css` is imported by the host Tailwind entry.
- JIT workspace package: no build step; consumers transpile it.
- No Next, data access or product logic.

```sh
pnpm --filter @offscreen/design-system typecheck
pnpm --filter @offscreen/design-system test
```
