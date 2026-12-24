import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { renderScopedHook } from '../test/fixtures/render';
import { server } from '../test/server';
import { useStart } from './use-start';
import { useStartDraft } from './use-start-draft';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

describe('useStartDraft', () => {
  it('STW-47 has no start to agree to before there is a prompt and a maximum', () => {
    server.use(
      http.get('*/api/*/*', () => HttpResponse.error()),
      http.get('*/api/*', () => HttpResponse.error()),
    );
    const { result } = renderScopedHook(() =>
      useStartDraft('o', useStart({ ownerTag: 'o' })),
    );
    expect(result.current.request).toBeNull();
  });
});
