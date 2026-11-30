# IF-E1-01 | assigned proof

T02 package tests and legacy pure current-authority tests ran before join. No SQL, paid or native fixture.

Evidence at source `d8745ad3745d0e17aac18abc54e0b9ab94506333`, worktree `/home/dskul/projects/offscreen-rpg-if-e1-01`:

- `pnpm --filter @offscreen/usage-policy build` then `pnpm --filter @offscreen/usage-policy test`: 10/10 PASS, including the numeric minimum money string `99` among `99`, `100` and `999999999999999`, plus disabled, route and funding refusals, window source order, and the generated-token reasoning ceiling.
- `pnpm exec turbo run build --filter=@offscreen/story-engine...`: PASS.
- The assigned legacy pair needed `@offscreen/lab-support` built first (`pnpm exec turbo run build --filter=@offscreen/lab-support...`, 15/15). Then `node --test` on `obs00-b-current-authority-contract.test.mjs` and `obs00-b-fail-closed-authority.test.mjs`: 3/3 PASS. Those tests import the story-engine forwarder.

SQL, native runtime and provider calls NOT RUN. IF-E1-02 consumes the new pure export. IF-E1-16 repeats joint closure. The existing V1 microusd schema accepts at most 15 digits, so a value above 2^53 is not a valid input to this resolver.
