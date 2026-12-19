import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

/** By default a deployment without the library routes. */
export const server = setupServer(
  http.get('*/api/stories/:storyId/passages/:number/library', () =>
    HttpResponse.json({ code: 'not_found' }, { status: 404 }),
  ),
);
