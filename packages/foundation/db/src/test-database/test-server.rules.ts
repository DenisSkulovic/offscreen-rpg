export type TestLogin = 'runtime' | 'owner' | 'admin';
export type LoginUrls = Readonly<Record<TestLogin, string>>;

export function readServerUrl(
  _env: Readonly<Record<string, string | undefined>>,
): string {
  throw new Error('not built');
}

export function toLoginUrls(_serverUrl: string, _database: string): LoginUrls {
  throw new Error('not built');
}
