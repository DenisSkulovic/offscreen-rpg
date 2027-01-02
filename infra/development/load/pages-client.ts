// One open story page as `pnpm dev:load:pages` plays it (DEV-95): it listens or asks, and reads
// its story as the web page does, and for the failures comes back as a browser does (DEV-98).
import { createHmac } from 'node:crypto';
import { get } from 'node:http';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { z } from 'zod';
import type { PageLedger } from './pages-ledger.ts';

/** How long one request is waited for. */
const ANSWER_MS = 30_000;
/** What the web page waits between two reads while a passage is written and nothing changes (SPW-65). */
const ASK_WAITS_MS = [2_000, 3_000, 5_000, 10_000] as const;
/** What a browser waits before it connects again, until a stream names another wait. */
const BROWSER_RETRY_MS = 3_000;
/** As `keepStreamOpen` waits after an answer that is no stream: doubling, and half of it random. */
const FIRST_WAIT_MS = 2_000;
const LONGEST_WAIT_MS = 60_000;

/** How one connection ended up: a stream, an answer that is none, or no connection at all. */
type Outcome = 'stream' | 'no stream' | 'no connection';

/** What a page that comes back tells of its way. */
export interface Returns {
  lost(atMs: number): void;
  returned(atMs: number): void;
}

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
  private returns: Returns | undefined;
  private returning: NodeJS.Timeout | undefined;
  private retryMs = BROWSER_RETRY_MS;
  /** Whether a stream is open. */
  connected = false;
  /** What the last answered read showed. */
  private title: string | undefined;
  /** Whether the API closed the stream. */
  lost = false;
  /** Reads that were refused or got no answer. */
  failedReads = 0;
  /** Is told the version of the story at each read. */
  onVersion: (version: number, atMs: number) => void = () => undefined;
  /** Is told when each read of the story begins. */
  onRead: (atMs: number) => void = () => undefined;

  constructor(reader: Reader) {
    this.reader = reader;
  }

  async signIn(): Promise<void> {
    const { url, cookie } = this.reader;
    const answer = await fetch(`${url}/api/me`, {
      headers: { cookie },
      signal: AbortSignal.timeout(ANSWER_MS),
    });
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

  /**
   * Opens the stream, and reads once it is open, as the page does. A page that is given `returns`
   * comes back after a loss; another one stays without its stream.
   */
  async listen(returns?: Returns): Promise<void> {
    this.returns = returns;
    const outcome = await this.connect();
    if (outcome !== 'stream') {
      throw new Error(`dev: a stream was not opened: ${outcome}`);
    }
    await this.read();
  }

  /** One connection for the stream, as an `EventSource` makes it. */
  private connect(): Promise<Outcome> {
    return new Promise((resolve) => {
      const { url, cookie, storyId } = this.reader;
      const owner = encodeURIComponent(this.ownerTag);
      const failed = () => {
        resolve('no connection');
      };
      this.request = get(
        `${url}/api/stories/${storyId}/events?owner=${owner}`,
        { headers: { cookie }, agent: false },
        (response) => {
          // Only the answer has a limit: the stream stays quiet for long.
          this.request?.setTimeout(0);
          if (response.statusCode !== 200) {
            this.request?.destroy();
            resolve('no stream');
            return;
          }
          this.follows(response);
          resolve('stream');
        },
      );
      this.request.setTimeout(ANSWER_MS, () => {
        this.request?.destroy(new Error('dev: a stream was not answered'));
      });
      this.request.on('error', failed);
    });
  }

  /** Reads at each notice of the open stream, keeps the wait it names, and sees its end. */
  private follows(response: IncomingMessage): void {
    this.connected = true;
    let rest = '';
    response.setEncoding('utf8');
    response.on('data', (chunk: string) => {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop() ?? '';
      for (const line of lines) {
        if (line.startsWith('retry:')) {
          this.retryMs = Number(line.slice('retry:'.length));
        }
      }
      if (lines.some((line) => line.startsWith('data:'))) {
        this.readInPassing();
      }
    });
    // A connection that breaks says so here too; `close` follows.
    response.on('error', () => undefined);
    response.on('close', () => {
      this.connected = false;
      if (this.done) {
        return;
      }
      this.lost = true;
      if (this.returns) {
        this.returns.lost(performance.now());
        this.comeBack(this.returns).catch(() => undefined);
      }
    });
  }

  /**
   * After a lost or refused connection the browser connects again by itself. After an answer that
   * is no stream it gives up, and the page waits, reads and connects, as `keepStreamOpen` does.
   */
  private async comeBack(returns: Returns): Promise<void> {
    let outcome: Outcome = 'no connection';
    let refusals = 0;
    while (outcome !== 'stream' && !this.done) {
      if (outcome === 'no stream') {
        const longest = Math.min(
          FIRST_WAIT_MS * 2 ** refusals,
          LONGEST_WAIT_MS,
        );
        refusals += 1;
        await this.wait((longest * (1 + Math.random())) / 2);
        await this.read().catch(() => undefined);
      } else {
        await this.wait(this.retryMs);
      }
      outcome = await this.connect();
    }
    if (outcome === 'stream' && !this.done) {
      returns.returned(performance.now());
      this.readInPassing();
    }
  }

  /** Never ends for a page that is closed meanwhile. */
  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      this.returning = setTimeout(resolve, ms);
    });
  }

  /** A page without a connection asks, longer and longer apart until its story changes. */
  ask(): void {
    let asked = 0;
    let shown: string | undefined;
    const askIn = (ms: number) => {
      this.asking = setTimeout(() => {
        const next = () => {
          if (this.done) {
            return;
          }
          asked = this.title === shown ? asked + 1 : 0;
          shown = this.title;
          const wait = ASK_WAITS_MS[Math.min(asked, ASK_WAITS_MS.length - 1)];
          askIn((wait ?? ASK_WAITS_MS[0]) * (0.75 + Math.random() / 2));
        };
        this.read().then(next, next);
      }, ms);
    };
    // The first asks are spread over one wait.
    askIn(Math.random() * ASK_WAITS_MS[0]);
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

  /** A read that nothing waits for; one that fails is counted. */
  private readInPassing(): void {
    this.read().catch(() => undefined);
  }

  close(): void {
    this.done = true;
    clearTimeout(this.asking);
    clearTimeout(this.returning);
    this.request?.destroy();
  }

  private async readUntilCurrent(): Promise<void> {
    this.again = false;
    this.onRead(performance.now());
    const title = await this.readTitle().catch(() => undefined);
    if (title !== undefined) {
      this.title = title;
      this.onVersion(Number(title.slice(1)), performance.now());
    } else if (!this.done) {
      this.failedReads += 1;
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
      signal: AbortSignal.timeout(ANSWER_MS),
    });
    const body: unknown = await answer.json();
    return answer.ok ? storySchema.parse(body).title : undefined;
  }
}
