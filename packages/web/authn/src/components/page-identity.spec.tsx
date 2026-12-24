import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { OwnerScope } from './owner-scope';
import { PageIdentity } from './page-identity';

/** Hands the scope's query client to the case. */
function Probe({ onClient }: { onClient: (client: QueryClient) => void }) {
  onClient(useQueryClient());
  return null;
}

describe('PageIdentity', () => {
  it('AW-16 drops the private interface and reloads once for another session', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    const clients = new Set<QueryClient>();
    const scope = (ownerTag: string, children: ReactNode) => (
      <OwnerScope ownerTag={ownerTag}>
        <Probe onClient={(client) => clients.add(client)} />
        {children}
      </OwnerScope>
    );
    const effect = vi.fn();
    function Private() {
      effect();
      return <p>private of b</p>;
    }
    const view = render(scope('a', <p>private of a</p>));
    const [first] = clients;
    first?.setQueryData(['private'], 'secret');
    view.rerender(
      // The layout keeps its first tag even if it is handed a new one.
      scope(
        'b',
        <>
          <p>private of a</p>
          <PageIdentity ownerTag="b">
            <Private />
          </PageIdentity>
        </>,
      ),
    );
    await waitFor(() => {
      expect(reload).toHaveBeenCalledTimes(1);
    });
    expect(effect).not.toHaveBeenCalled();
    expect(screen.queryByText('private of a')).not.toBeInTheDocument();
    expect(first?.getQueryData(['private'])).toBeUndefined();
  });

  it('AW-16 a page outside a scope is a defect', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() =>
      render(<PageIdentity ownerTag="a">private</PageIdentity>),
    ).toThrow('PageIdentity requires OwnerScope');
  });
});
