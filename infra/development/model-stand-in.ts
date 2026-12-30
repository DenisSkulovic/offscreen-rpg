// The scripted writer over HTTP, for a release that may not pay a model supplier (WL-46): the Kind
// environment runs these two files from the Worker image. A completion is asked for at a path ending
// `/chat/completions`, and the record of one at a path ending `/generation`.
import { createServer, type IncomingMessage } from 'node:http';
import process from 'node:process';
import { buffer } from 'node:stream/consumers';
import { generation, script } from './scripted-model.ts';

async function answer(request: IncomingMessage): Promise<Response> {
  const url = new URL(request.url ?? '/', 'http://model-stand-in');
  if (url.pathname.endsWith('/generation')) {
    return generation(url.searchParams.get('id') ?? '');
  }
  if (!url.pathname.endsWith('/chat/completions')) {
    return new Response('not found', { status: 404 });
  }
  return script(await buffer(request));
}

const server = createServer((request, response) => {
  answer(request)
    .catch(() => new Response('refused', { status: 400 }))
    .then(async (reply) => {
      response.writeHead(reply.status, Object.fromEntries(reply.headers));
      response.end(await reply.text());
    })
    .catch(() => response.destroy());
});
server.listen(Number(process.env.PORT ?? 8080), () => {
  const address = server.address();
  if (address !== null && typeof address === 'object') {
    console.log(address.port);
  }
});
