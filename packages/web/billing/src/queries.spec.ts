import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { CHECKOUT_URL, holdPost, refusal } from '../test/fixtures/api';
import { active } from '../test/fixtures/views';
import { server } from '../test/server';
import { billingOptions, confirmMembership, openPaymentPage } from './queries';

const ownerTag = 'owner-tag-1';

describe('billingOptions', () => {
  it('BLW-9 reads the membership with the owner tag, under a key of that session', async () => {
    const owners: (string | null)[] = [];
    server.use(
      http.get('*/api/billing', ({ request }) => {
        owners.push(request.headers.get('x-offscreen-owner'));
        return HttpResponse.json(active);
      }),
    );
    const options = billingOptions(ownerTag);
    await expect(scopedQueryClient().query(options)).resolves.toEqual(active);
    expect(owners).toEqual([ownerTag]);
    expect(options.queryKey).toEqual(['billing', ownerTag, 'membership']);
  });

  it('BLW-8 an answer that is not a view is a failure, never an invented view', async () => {
    server.use(
      http.get('*/api/billing', () =>
        HttpResponse.json({ ...active, membership: 'gold' }),
      ),
    );
    await expect(
      scopedQueryClient().query(billingOptions(ownerTag)),
    ).rejects.toMatchObject({ status: 200 });
  });
});

describe('the commands', () => {
  it('BLW-4 BLW-9 a payment page answers its address, or its refusal', async () => {
    const post = holdPost('checkout', () =>
      HttpResponse.json({ url: CHECKOUT_URL }),
    );
    post.release();
    await expect(openPaymentPage('checkout', { ownerTag })).resolves.toEqual({
      url: CHECKOUT_URL,
    });
    expect(post.owners).toEqual([ownerTag]);
    server.use(http.post('*/api/billing/portal', refusal(409, 'no_customer')));
    await expect(openPaymentPage('portal', { ownerTag })).rejects.toMatchObject(
      { code: 'no_customer' },
    );
  });

  it('BLW-5 BLW-9 the confirmation answers the refreshed view', async () => {
    const post = holdPost('refresh', () => HttpResponse.json(active));
    post.release();
    await expect(confirmMembership({ ownerTag })).resolves.toEqual(active);
    expect(post.owners).toEqual([ownerTag]);
  });
});
