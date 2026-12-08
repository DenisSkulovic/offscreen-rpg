import { expect, test } from './fixtures/test';

// Home copy is not settled on this branch (W6-09 T02): FSX section 2 says "Verified empty ... : Begin".
test('a signed-in player with no stories sees the verified empty Home', async ({
  page,
  sessions,
  egress,
}) => {
  await sessions.signIn(page);
  await page.goto('/home');
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByRole('link', { name: /begin/i })).toBeVisible();
  expect(egress).toEqual([]);
});
