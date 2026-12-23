// The slice of `usage-operator.mjs` the end-to-end harness (TypeScript) calls.
/** The services of `@offscreen/usage/administration`; the harness passes them through untouched. */
export type UsageAdministration = Record<string, unknown>;
export function provisionScripted(
  usage: UsageAdministration,
  db: unknown,
): Promise<number>;
export function fundScriptedAccount(
  usage: UsageAdministration,
  db: unknown,
  userId: string,
): Promise<string>;
