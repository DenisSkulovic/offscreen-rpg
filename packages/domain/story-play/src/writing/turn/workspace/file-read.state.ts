/** One file as the attempt last read it. */
interface FileReadRecord {
  path: string;
  readAt: Date;
  modifiedAtRead: Date;
  scope?: string;
}

/** The read records of one attempt; a write needs the file read since its last change. */
export class FileReadState {
  private readonly records = new Map<string, FileReadRecord>();

  recordRead(path: string, modifiedAt: Date, scope?: string): void {
    this.records.set(path, {
      path,
      readAt: new Date(),
      modifiedAtRead: modifiedAt,
      ...(scope === undefined ? {} : { scope }),
    });
  }

  getReadRecord(path: string): FileReadRecord | undefined {
    return this.records.get(path);
  }

  needsReRead(
    path: string,
    currentModifiedAt: Date,
  ): { needsReRead: boolean; reason?: string } {
    const record = this.records.get(path);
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
