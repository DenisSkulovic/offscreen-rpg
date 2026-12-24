// The end-to-end page check, on pages that break one rule each. It needs a browser, not the server.
import { expect, test } from '@playwright/test';
import { readBarriers } from '../../e2e/support/page-checks';

const page = (body: string) =>
  `<!doctype html><html lang="en"><title>Page</title><body>${body}</body></html>`;

test('a page with one main region and its headings in order has no barrier', async ({
  page: tab,
}) => {
  await tab.setContent(
    page('<main><h1>Page</h1><h2>Part</h2><p>Text</p></main>'),
  );
  expect(await readBarriers(tab, [])).toEqual([]);
});

for (const [rule, body] of [
  ['page-has-heading-one', '<main><h2>Part</h2></main>'],
  ['heading-order', '<main><h1>Page</h1><h3>Part</h3></main>'],
  ['landmark-one-main', '<h1>Page</h1>'],
  ['region', '<main><h1>Page</h1></main><p>Text</p>'],
] as const) {
  test(`a page that breaks ${rule} has that barrier`, async ({ page: tab }) => {
    await tab.setContent(page(body));
    expect((await readBarriers(tab, [])).join()).toContain(`${rule}: `);
  });
}

test('an owed rule is left out until the page keeps it', async ({
  page: tab,
}) => {
  const owed = ['page-has-heading-one'];
  await tab.setContent(page('<main><h2>Part</h2></main>'));
  expect(await readBarriers(tab, owed)).toEqual([]);
  await tab.setContent(page('<main><h1>Page</h1></main>'));
  expect(await readBarriers(tab, owed)).toHaveLength(1);
});
