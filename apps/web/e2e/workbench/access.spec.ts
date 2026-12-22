// The embedded workbench's access rule on the real story path (SWB-1, SWB-2).
// Run: OFFSCREEN_E2E_PROFILE=workbench pnpm test:e2e workbench/access.spec.ts --workers=1
import { randomUUID } from 'node:crypto';
import { writePrompt, startAndOpen } from '../fixtures/first-story';
import { expect, test } from '../fixtures/test';
import { readMe } from '../support/api';
import { must } from '../support/workspace';
import { fundUser } from '../support/funding';

test.skip(
  ({ stack }) => stack.profile !== 'workbench',
  'needs OFFSCREEN_E2E_PROFILE=workbench',
);

test('an ordinary owner gets no capability and no inspection data', async ({
  page,
  sessions,
  stack,
}) => {
  const user = await sessions.signIn(page);
  await fundUser(stack.funding, user.userId);
  await writePrompt(page);
  await startAndOpen(page);
  const storyId = must(
    new URL(page.url()).pathname.split('/').at(-1),
    'story id in the URL',
  );
  const { ownerTag } = await readMe(page.request);
  const get = (path: string) =>
    page.request.get(`/api/dev/${path}`, {
      headers: { 'x-offscreen-owner': ownerTag },
    });

  expect(await (await get('capabilities')).json()).toMatchObject({
    inspect: false,
  });
  expect((await get(`stories/${storyId}/steps`)).status()).toBe(404);
  const passage = await page
    .getByRole('article')
    .getByRole('paragraph')
    .first()
    .innerText();
  const inspectionReads: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/dev/stories/')) {
      inspectionReads.push(pathname);
    }
  });
  // "Not found" is what the person is shown, not the status: `next dev` streams the route's loading
  // state before the server has checked access, so the status is already 200 when it refuses. The
  // same answer for an unknown story says nothing about whether one exists.
  for (const id of [storyId, randomUUID()]) {
    const response = must(
      await page.goto(`/dev/stories/${id}`),
      'the workbench page response',
    );
    await expect(
      page.getByRole('heading', { name: 'Page not found' }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Story workbench' }),
    ).toHaveCount(0);
    expect(await response.text()).not.toContain(passage);
  }
  expect(inspectionReads).toEqual([]);
});
