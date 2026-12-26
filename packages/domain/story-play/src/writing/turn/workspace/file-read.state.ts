import type { FileRead } from '../../../tools/story-tool.types.js';

/**
 * The files read, held as plain data in the list a tool call is given (SP-244); a write needs the file
 * read since its last change.
 */
export class FileReadState {
  constructor(
    private readonly records: Map<string, FileRead> = new Map<
      string,
      FileRead
    >(),
  ) {}

  recordRead(path: string, modifiedAt: Date, scope?: string): void {
    this.records.set(path, {
      path,
      readAt: new Date().toISOString(),
      modifiedAtRead: modifiedAt.toISOString(),
      ...(scope === undefined ? {} : { scope }),
    });
  }

  getReadRecord(path: string) {
    const record = this.records.get(path);
    return record === undefined
      ? undefined
      : {
          ...record,
          readAt: new Date(record.readAt),
          modifiedAtRead: new Date(record.modifiedAtRead),
        };
  }

  needsReRead(
    path: string,
    currentModifiedAt: Date,
  ): { needsReRead: boolean; reason?: string } {
    const record = this.getReadRecord(path);
    if (record === undefined) {
      return { needsReRead: true, reason: 'not read' };
    }
    return record.modifiedAtRead < currentModifiedAt
      ? { needsReRead: true, reason: 'changed since read' }
      : { needsReRead: false };
  }

  clearReadRecord(path: string): void {
    this.records.delete(path);
  }

  clear(): void {
    this.records.clear();
  }
}
