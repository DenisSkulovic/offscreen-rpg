import { createServer, type Socket } from 'node:net';
import { must } from './must.js';

/**
 * A loopback stand-in for a Redis server, speaking just enough RESP2 for the offline specification
 * tests: AUTH, CLIENT, PING, SELECT, GET, SET, SUBSCRIBE and UNSUBSCRIBE. It lets the tests observe
 * what the real SDK, as this package configures it, does on the wire. The integration suite checks
 * the same statements against a real Redis.
 */

type Reply = { simple: string } | string | number | null | Error | Reply[];

export interface StubRedis {
  /** A URL for `user:pw` on this server. */
  readonly url: string;
  /** Every command received, by connection number (1-based, in accept order). */
  readonly commands: { connection: number; args: string[] }[];
  /** Connections accepted since start. */
  accepted(): number;
  /** While frozen, the server reads commands but answers nothing; `thaw` answers them in order. */
  freeze(): void;
  thaw(): void;
  /** Commands (upper case) answered after this many milliseconds. */
  readonly delay: Map<string, number>;
  /** Commands (upper case) answered with this error message. */
  readonly refuse: Map<string, string>;
  /** Sends a message to every connection subscribed to `channel`; returns how many. */
  publish(channel: string, message: string): number;
  /** Destroys every open connection; the server keeps accepting new ones. */
  dropConnections(): void;
  close(): Promise<void>;
}

export async function startStubRedis(): Promise<StubRedis> {
  const sockets = new Set<Socket>();
  const subscriptions = new Map<Socket, Set<string>>();
  const patternSubscriptions = new Map<Socket, Set<string>>();
  const commands: StubRedis['commands'] = [];
  let frozen: Promise<void> = Promise.resolve();
  let thaw: () => void = () => undefined;
  const delay = new Map<string, number>();
  const refuse = new Map<string, string>();
  const values = new Map<string, string>();
  let accepted = 0;

  const answer = (socket: Socket, args: string[]): Reply | undefined => {
    const name = must(args[0]).toUpperCase();
    const refusal = refuse.get(name);
    if (refusal !== undefined) {
      return new Error(refusal);
    }
    switch (name) {
      case 'AUTH':
      case 'CLIENT':
      case 'SELECT':
        return { simple: 'OK' };
      case 'PING':
        return { simple: 'PONG' };
      case 'GET':
        return values.get(must(args[1])) ?? null;
      case 'SET':
        values.set(must(args[1]), must(args[2]));
        return { simple: 'OK' };
      case 'PSUBSCRIBE':
      case 'PUNSUBSCRIBE': {
        const patterns = patternSubscriptions.get(socket) ?? new Set<string>();
        patternSubscriptions.set(socket, patterns);
        const verb = name.toLowerCase();
        for (const pattern of args.slice(1)) {
          if (verb === 'psubscribe') {
            patterns.add(pattern);
          } else {
            patterns.delete(pattern);
          }
          socket.write(encode([verb, pattern, patterns.size]));
        }
        return undefined;
      }
      case 'SUBSCRIBE':
      case 'UNSUBSCRIBE': {
        const channels = subscriptions.get(socket) ?? new Set<string>();
        subscriptions.set(socket, channels);
        const verb = name.toLowerCase();
        for (const channel of args.slice(1)) {
          if (verb === 'subscribe') {
            channels.add(channel);
          } else {
            channels.delete(channel);
          }
          socket.write(encode([verb, channel, channels.size]));
        }
        return undefined;
      }
      default:
        return new Error(`ERR unknown command '${name}'`);
    }
  };

  const server = createServer((socket) => {
    accepted += 1;
    const connection = accepted;
    sockets.add(socket);
    socket.on('close', () => {
      sockets.delete(socket);
      subscriptions.delete(socket);
      patternSubscriptions.delete(socket);
    });
    socket.on('error', () => undefined);
    let buffer = Buffer.alloc(0);
    // Replies leave in command order, as from a real server.
    let replies: Promise<void> = Promise.resolve();
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const parsed = parseCommand(buffer);
        if (parsed === undefined) {
          return;
        }
        buffer = buffer.subarray(parsed.length);
        commands.push({ connection, args: parsed.args });
        const args = parsed.args;
        const wait = delay.get(must(args[0]).toUpperCase()) ?? 0;
        const gate = frozen;
        replies = replies
          .then(() => gate)
          .then(() => new Promise((resolve) => setTimeout(resolve, wait)))
          .then(() => {
            if (!socket.writable) {
              return;
            }
            const reply = answer(socket, args);
            if (reply !== undefined) {
              socket.write(encode(reply));
            }
          });
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('stub server has no port');
  }

  return {
    url: `redis://cache:pw@127.0.0.1:${String(address.port)}`,
    commands,
    accepted: () => accepted,
    freeze() {
      frozen = new Promise((resolve) => (thaw = resolve));
    },
    thaw() {
      thaw();
      frozen = Promise.resolve();
    },
    delay,
    refuse,
    publish(channel, message) {
      let count = 0;
      for (const [socket, channels] of subscriptions) {
        if (channels.has(channel)) {
          socket.write(encode(['message', channel, message]));
          count += 1;
        }
      }
      for (const [socket, patterns] of patternSubscriptions) {
        for (const pattern of patterns) {
          if (globMatches(pattern, channel)) {
            socket.write(encode(['pmessage', pattern, channel, message]));
            count += 1;
          }
        }
      }
      return count;
    },
    dropConnections() {
      for (const socket of sockets) {
        socket.destroy();
      }
    },
    async close() {
      for (const socket of sockets) {
        socket.destroy();
      }
      await new Promise<void>((resolve) =>
        server.close(() => {
          resolve();
        }),
      );
    },
  };
}

/** Polls `done` every 10 ms; fails after `ms`. */
export async function until(done: () => boolean, ms = 3000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!done()) {
    if (Date.now() > deadline) {
      throw new Error('condition not reached in time');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function encode(reply: Reply): string {
  if (reply === null) {
    return '$-1\r\n';
  }
  if (reply instanceof Error) {
    return `-${reply.message}\r\n`;
  }
  if (typeof reply === 'number') {
    return `:${String(reply)}\r\n`;
  }
  if (typeof reply === 'string') {
    return `$${String(Buffer.byteLength(reply))}\r\n${reply}\r\n`;
  }
  if (Array.isArray(reply)) {
    return `*${String(reply.length)}\r\n${reply.map(encode).join('')}`;
  }
  return `+${reply.simple}\r\n`;
}

/** Parses one RESP array of bulk strings, as clients send commands. */
function parseCommand(
  buffer: Buffer,
): { args: string[]; length: number } | undefined {
  const line = (from: number) => {
    const end = buffer.indexOf('\r\n', from);
    return end === -1
      ? undefined
      : { text: buffer.toString('latin1', from, end), next: end + 2 };
  };
  const head = line(0);
  if (head === undefined) {
    return undefined;
  }
  const count = Number(head.text.slice(1));
  const args: string[] = [];
  let offset = head.next;
  for (let i = 0; i < count; i += 1) {
    const size = line(offset);
    if (size === undefined) {
      return undefined;
    }
    const length = Number(size.text.slice(1));
    if (buffer.length < size.next + length + 2) {
      return undefined;
    }
    args.push(buffer.toString('utf8', size.next, size.next + length));
    offset = size.next + length + 2;
  }
  return { args, length: offset };
}

/** Only the `*` wildcard, which is all the tests use. */
function globMatches(pattern: string, text: string): boolean {
  const escaped = pattern
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${escaped.join('.*')}$`).test(text);
}
