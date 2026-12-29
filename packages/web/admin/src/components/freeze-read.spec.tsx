import { queryOptions, useQuery } from '@tanstack/react-query';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithClient } from '../../test/fixtures/render';
import { OBSERVED } from '../../test/fixtures/usage';
import { FreezeRead } from './freeze-read';

const exampleOptions = (queryFn: () => Promise<Example>) =>
  queryOptions({ queryKey: ['freeze'], queryFn, retry: false });

function Example({ queryFn }: { queryFn: () => Promise<Example> }) {
  const read = useQuery(exampleOptions(queryFn));
  return (
    <FreezeRead read={read} subject="The account’s freeze">
      {(data, current) => (
        <p>
          {data.words}, {current ? 'current' : 'stale'}
        </p>
      )}
    </FreezeRead>
  );
}

interface Example {
  observedAt: string;
  words: string;
}

const never = () => new Promise<Example>(() => undefined);

describe('FreezeRead', () => {
  it('ADW-9 ADW-17 says what is being read, and shows nothing of it yet', () => {
    renderWithClient(<Example queryFn={never} />);
    expect(
      screen.getByText('Loading the account’s freeze'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/current|stale/)).not.toBeInTheDocument();
  });

  it('ADW-17 hands on what was read as current', async () => {
    const data = { observedAt: OBSERVED, words: 'read' };
    renderWithClient(<Example queryFn={() => Promise.resolve(data)} />);
    expect(await screen.findByText('read, current')).toBeInTheDocument();
  });

  it('ADW-9 says that it could not be loaded', async () => {
    renderWithClient(
      <Example queryFn={() => Promise.reject(new Error('down'))} />,
    );
    expect(
      await screen.findByText('The account’s freeze could not be loaded.'),
    ).toBeInTheDocument();
  });
});
