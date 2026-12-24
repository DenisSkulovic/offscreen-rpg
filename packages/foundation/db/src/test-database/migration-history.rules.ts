export type MigrationHistory = Readonly<Record<string, string>>;

export function cutJournal(
  _journal: string,
  _upTo?: string,
): { text: string; tags: string[] } {
  throw new Error('not built');
}

export function nameTemplate(_history: MigrationHistory): string {
  throw new Error('not built');
}
