/** Decoded-text memo bound per `readTexts` call. */
const MEMO_BYTES = 64 * 1024 * 1024;

/** Decoded texts keyed by row id, oldest evicted first once over the byte bound. */
export class ReadMemoState {
  private readonly entries = new Map<string, string>();
  private bytes = 0;

  find(id: string): string | undefined {
    return this.entries.get(id);
  }

  set(id: string, text: string): void {
    if (this.entries.has(id)) {
      return;
    }
    this.entries.set(id, text);
    this.bytes += Buffer.byteLength(text);
    for (const [oldest, oldestText] of this.entries) {
      if (this.bytes <= MEMO_BYTES || this.entries.size === 1) {
        break;
      }
      this.entries.delete(oldest);
      this.bytes -= Buffer.byteLength(oldestText);
    }
  }
}
