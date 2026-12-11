# DEV-07E-06 | Remaining backend typed-rule inventory

Measurement-only on fourteen production `src/` scopes. Standard = root `eslint.config.mjs`. Typed = archived DEV-07E-01 `eslint.qualify-selected.config.mjs`.

## Scope coverage

| Package              | Production .ts files |
| -------------------- | -------------------: |
| agents               |                   13 |
| entitlements         |                    6 |
| admin                |                   11 |
| content-packages     |                   17 |
| stories              |                   18 |
| storyteller          |                   25 |
| cache                |                    5 |
| db                   |                    9 |
| object-storage       |                    5 |
| observability        |                    6 |
| temporal-payloads    |                    7 |
| text-versioning      |                    2 |
| authn                |                    8 |
| document-collections |                   30 |

**Total linted files:** 162. **Identical file set** across standard and typed runs: yes.

## Resource measurements

| Mode           | Exit | Errors | Warnings | Fatals | Wall (s) | Peak RSS |
| -------------- | ---: | -----: | -------: | -----: | -------: | -------: |
| Standard       |    0 |      0 |        0 |      0 |     2.34 |  557 MiB |
| Typed selected |    1 |      4 |        0 |      0 |     9.91 | 1641 MiB |

## Per-package diagnostic totals

| Package              | Std err | Std warn | Typed err | Typed warn | Selected-rule findings |
| -------------------- | ------: | -------: | --------: | ---------: | ---------------------: |
| agents               |       0 |        0 |         0 |          0 |                      0 |
| entitlements         |       0 |        0 |         0 |          0 |                      0 |
| admin                |       0 |        0 |         1 |          0 |                      1 |
| content-packages     |       0 |        0 |         0 |          0 |                      0 |
| stories              |       0 |        0 |         0 |          0 |                      0 |
| storyteller          |       0 |        0 |         0 |          0 |                      0 |
| cache                |       0 |        0 |         0 |          0 |                      0 |
| db                   |       0 |        0 |         1 |          0 |                      1 |
| object-storage       |       0 |        0 |         0 |          0 |                      0 |
| observability        |       0 |        0 |         0 |          0 |                      0 |
| temporal-payloads    |       0 |        0 |         0 |          0 |                      0 |
| text-versioning      |       0 |        0 |         0 |          0 |                      0 |
| authn                |       0 |        0 |         0 |          0 |                      0 |
| document-collections |       0 |        0 |         2 |          0 |                      2 |

## Selected-rule findings

### @typescript-eslint/no-floating-promises (3)

- `packages/foundation/db/src/migrations/cli.ts:31` — Promises must be awaited, end with a call to .catch, or end with a call to .then with a rejection handler. — `void main();`
- `packages/platform/document-collections/src/search/bounded-match.ts:133` — Promises must be awaited, end with a call to .catch, or end with a call to .then with a rejection handler. — `    void close();`
- `packages/platform/document-collections/src/search/bounded-match.ts:175` — Promises must be awaited, end with a call to .catch, or end with a call to .then with a rejection handler. — `    void close();`

### @typescript-eslint/switch-exhaustiveness-check (1)

- `packages/domain/admin/src/operations.ts:81` — Switch is not exhaustive. Cases not matched: "commitUnknown" — `  switch (result.status) {`

## Standard-rule debt (maintained config)

Counts that would block a future `--max-warnings 0` on these scopes alone.

| Rule | Severity | Count |
| ---- | -------- | ----: |

_Zero errors and zero warnings on these fourteen scopes under the maintained root config._

## Suppressions (standard rules, not selected-rule)

Both runs report one identical **used** directive on `packages/platform/document-collections/src/documents/path.ts:18` — `no-control-regex` (justification: control characters are exactly what is refused). That suppression silences a real finding on an intentional control-character probe; it does **not** emit a warning and does **not** by itself block `--max-warnings 0` on these scopes (maintained standard mode is 0 errors / 0 warnings here).

Do not confuse this with an **unused** `eslint-disable` directive, which would count as a warning under `--max-warnings 0`. No such unused-disable warnings appear on these fourteen globs.

No suppressions target the five selected typed rules.

## Standard findings that change with native type information

None on these scopes: typed overlay reports the same non-selected rule findings as standard (zero each); the four additional typed errors are exclusively the five selected rules.

## Additional production TS/TSX outside `src/` glob

- `packages/platform/authn/scripts/auth.generate.ts`
