// Publishes the notices of the changes that `pnpm dev:load:pages` makes, as the Worker does, with
// the few bytes of the Redis protocol that this needs: this package has no Redis client.
import { once } from 'node:events';
import { connect } from 'node:net';

export interface NoticePublisher {
  publish(storyIds: readonly string[]): void;
  close(): void;
}

function toCommand(...words: readonly string[]): string {
  return `*${String(words.length)}\r\n${words
    .map((word) => `$${String(Buffer.byteLength(word))}\r\n${word}\r\n`)
    .join('')}`;
}

/** Fails unless the server takes the login, which only the Redis of this run does (DEV-97). */
export async function openPublisher(url: string): Promise<NoticePublisher> {
  const { port, username, password } = new URL(url);
  const socket = connect(Number(port), '127.0.0.1');
  await once(socket, 'connect');
  const answered = once(socket, 'data');
  socket.write(toCommand('AUTH', username, password));
  const answer: unknown[] = await answered;
  if (!String(answer[0]).startsWith('+OK')) {
    socket.destroy();
    throw new Error('dev: the measurement refuses this Redis');
  }
  // The counts of receivers are read and dropped.
  socket.resume();
  return {
    publish: (storyIds) =>
      void socket.write(
        storyIds
          .map((id) => toCommand('PUBLISH', `story:${id}:hint`, '1'))
          .join(''),
      ),
    close: () => void socket.destroy(),
  };
}
