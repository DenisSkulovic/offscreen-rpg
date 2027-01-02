// One open story page as `pnpm dev:load:pages` plays it (DEV-95): it listens or asks, and reads
// its story as the web page does.
import { createHmac } from 'node:crypto';
import { get } from 'node:http';
import type { ClientRequest } from 'node:http';
import { z } from 'zod';
import type { PageLedger } from './pages-ledger.ts';

const meSchema = z.object({ ownerTag: z.string() });
const storySchema = z.object({ title: z.string() });

/** The cookie of a signed-in browser, signed as Better Auth signs it. */
export function toCookie(token: string, secret: string): string {
  const signature = createHmac('sha256', secret).update(token).digest('base64');
  return `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}`;
}

export interface Reader {
  readonly url: string;
  readonly cookie: string;
  readonly storyId: string;
}

export class StoryPage {
  private readonly reader: Reader;
  private ownerTag = '';
  private request: ClientRequest | undefined;
  private reading: Promise<void> | undefined;
  private again = false;
  private asking: NodeJS.Timeout | undefined;
  private done = false;
  /** Whether the API closed the stream. */
  lost = false;
  /** Is told the version of the story at each read. */
  onVersion: (version: number, atMs: number) => void = () => undefined;

  constructor(reader: Reader) {
    this.reader = reader;
  }

  async signIn(): Promise<void> {
    const { url, cookie } = this.reader;
    const answer = await fetch(`${url}/api/me`, { headers: { cookie } });
    if (!answer.ok) {
      throw new Error(`dev: /api/me answered ${String(answer.status)}`);
    }
    this.ownerTag = meSchema.parse(await answer.json()).ownerTag;
  }

  /** Tells the ledger of this scene what the page reads. */
  follow(ledger: PageLedger, page: number): void {
    this.onVersion = (version, atMs) => {
      ledger.saw(page, version, atMs);
    };
  }

  /** Opens the stream, and reads once it is open, as the page does. */
  async listen(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const { url, cookie, storyId } = this.reader;
      const owner = encodeURIComponent(this.ownerTag);
      this.request = get(
        `${url}/api/stories/${storyId}/events?owner=${owner}`,
        { headers: { cookie }, agent: false },
        (response) => {
          if (response.statusCode !== 200) {
            reject(
              new Error(
                `dev: a stream was refused with ${String(response.statusCode)}`,
              ),
            );
            return;
          }
          let rest = '';
          response.setEncoding('utf8');
          response.on('data', (chunk: string) => {
            const lines = (rest + chunk).split('\n');
            rest = lines.pop() ?? '';
            if (lines.some((line) => line.startsWith('data:'))) {
              this.readInPassing();
            }
          });
          response.on('close', () => {
            this.lost ||= !this.done;
          });
          resolve();
        },
      );
      this.request.on('error', (error) => {
        if (!this.done) {
          this.lost = true;
          reject(error);
        }
      });
    });
    await this.read();
  }

  /** A page without a connection asks in intervals of `everyMs`, a tenth apart from others. */
  ask(everyMs: number): void {
    const delay = everyMs * (1 + Math.random() * 0.1);
    // The first asks are spread over one interval.
    const askIn = (ms: number) => {
      this.asking = setTimeout(() => {
        const next = () => {
          if (!this.done) {
            askIn(delay);
          }
        };
        this.read().then(next, next);
      }, ms);
    };
    askIn(Math.random() * everyMs);
  }

  /** One read at a time; what arrives during one is read once after it. */
  read(): Promise<void> {
    if (this.reading) {
      this.again = true;
      return this.reading;
    }
    this.reading = this.readUntilCurrent().finally(() => {
      this.reading = undefined;
    });
    return this.reading;
  }

  /** A read that nothing waits for; one that fails shows in the pages that stay behind. */
  private readInPassing(): void {
    this.read().catch(() => undefined);
  }

  close(): void {
    this.done = true;
    clearTimeout(this.asking);
    this.request?.destroy();
  }

  private async readUntilCurrent(): Promise<void> {
    this.again = false;
    const title = await this.readTitle().catch(() => undefined);
    if (title !== undefined) {
      this.onVersion(Number(title.slice(1)), performance.now());
    }
    if (this.hasMore()) {
      await this.readUntilCurrent();
    }
  }

  private hasMore(): boolean {
    return this.again && !this.done;
  }

  /** The title of the story, `v<version>`; none where the read was refused. */
  async readTitle(): Promise<string | undefined> {
    const { url, cookie, storyId } = this.reader;
    const answer = await fetch(`${url}/api/stories/${storyId}`, {
      headers: { cookie, 'x-offscreen-owner': this.ownerTag },
    });
    const body: unknown = await answer.json();
    return answer.ok ? storySchema.parse(body).title : undefined;
  }
}
