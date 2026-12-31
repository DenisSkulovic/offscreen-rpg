# Vitest | unit and integration tests in TypeScript

**Owns:** how the test runner is set up and which of its features are used. **Does not own:** what a case may prove ([testing](../../rules/testing.md), [integration testing](../../rules/integration-testing.md)).

## Vitest, in TypeScript

- **[Vitest](https://vitest.dev) runs unit and integration tests, Playwright the end-to-end ones.** A unit has one `vitest.config.ts` with a project for each kind, built from the shared configuration. No other runner is added, and `node:test` is refused ([check of the kinds of test](../../project/PROJECT.md#stacks)).
- **Vitest's own features come first:** `test.extend` for what a case starts from, `globalSetup` for what a run needs once, `vi` for time and spies, `expect.poll` and `vi.waitFor` for waiting, `test.todo` for what is not built.
- **A library that relaxes itself in a test environment is told it is not in one.** Vitest sets `NODE_ENV` and `TEST`, and Better Auth then skips its origin checks. A unit that proves a security control of such a library clears both variables in its `vitest.config.ts`, as [the unit that clears the test variables](../../project/PROJECT.md#stacks) does.
- **The end of a case.** A stub that checks itself when a case ends uses `atCaseEnd` of the shared `config` package.
- **Test files and their helpers are `.ts`,** checked by the unit's `typecheck` and run without a build. A `.mjs` test is refused: nothing checks its types, so it keeps passing against a fake that no longer matches the real thing. `.mjs` stays only where a tool requires it.
