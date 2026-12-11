# API-03 | Auth module and terminal authentication retirement

**Owner direction:** Shape authentication as a conventional NestJS `AuthModule`; delete the in-app terminal pairing implementation while keeping shared identity schema and Better Auth behavior unchanged. Do not redesign Web V1 or touch `apps/web`.

**Agreed execution:** Remove `modules/terminal-auth/` and bootstrap wiring; introduce `AuthModule.register` owning Better Auth DI, `IdentityService`, identity and Web V1 session controllers; slim `api-providers` to database/cache lifecycle; drop `api-controllers.ts`; split `IdentityController` into `identity.controller.ts`; remove terminal routes from the Web V1 alias map; delete obsolete D08 API tests and terminal pairing integration test; remove `@offscreen/identity-interface` from `@offscreen/api` only.

**Evidence:** Commission on `main` baseline `fa8cfd13deeae29113d792143fbeca6208a61ac1`; published SHA recorded in commit `refactor(api): establish auth module and retire terminal authentication`.

**Remaining:** Temporal native-client fixtures still optionally import deleted API Foundation `rpc-scope.js` (`packages/platform/temporal-runtime/test/client-native.test.mjs` and foundation twin)—worker/Temporal cleanup, not API-03. Web and release-edge probe configs still reference `/api/terminal-auth` for edge qualification; product retirement of terminal clients is separate from this implementation removal.
