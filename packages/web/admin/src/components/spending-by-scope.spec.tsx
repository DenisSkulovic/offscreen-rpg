import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithClient } from '../../test/fixtures/render';
import { OBSERVED, OWNER_TAG, usage } from '../../test/fixtures/usage';
import { describeScope, SpendingByScope } from './spending-by-scope';

describe('SpendingByScope', () => {
  it('ADW-6 lists the first page by what each scope covers, with no further page to ask for', () => {
    renderWithClient(
      <SpendingByScope
        ownerTag={OWNER_TAG}
        targetUserId="u1"
        mode="live"
        usage={usage().modes.live}
        observedAt={OBSERVED}
      />,
    );
    expect(
      screen.getByText(
        'kind of usage language-model: settled $2.00, held $0.00',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /next page/i })).toBeNull();
  });

  it.each([
    [null, null, null, 'all spending'],
    [null, 'openrouter', null, 'supplier openrouter'],
    ['llm', 'openrouter', null, 'supplier openrouter for llm'],
    ['llm', 'openrouter', 'gpt', 'model gpt (llm via openrouter)'],
  ])('ADW-6 words the scope %s, %s, %s', (source, provider, item, words) => {
    expect(describeScope({ source, provider, item })).toBe(words);
  });
});
