// The embedded workbench's access rule on the real story path (SWB-1, SWB-2).
// Run: OFFSCREEN_E2E_PROFILE=workbench pnpm test:e2e workbench/access.spec.ts --workers=1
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
  const response = await page.goto(`/dev/stories/${storyId}`);
  expect(response?.status()).toBe(404);
  await expect(
    page.getByRole('heading', { name: 'Story workbench' }),
  ).toHaveCount(0);
});
