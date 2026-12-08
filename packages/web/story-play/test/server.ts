import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

/** By default a deployment without the archive routes. */
export const server = setupServer(
  http.get('*/api/stories/:storyId/archive', () =>
    HttpResponse.json({ code: 'not_found' }, { status: 404 }),
  ),
);
