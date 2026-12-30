import { render, screen, within } from '@testing-library/react';
import { Suspense } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { queryWrapper } from '../../test/fixtures/render';
import { OWNER, passage, STORY } from '../../test/fixtures/story';
import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { Passage } from './passage';
// Read from the disk before the cases, so that none pays for it; the passage still loads it late.
import './picture-slot';

// The application's router loads late parts through React's own Suspense; outside it Next does not.
vi.mock('next/dynamic', async () => ({
  default: (await import('next/dist/shared/lib/app-dynamic')).default,
}));

const article = (name: string) => screen.getByRole('article', { name });

describe('Passage', () => {
  it.each([
    ['one paragraph', 'The tide is <b>out</b>.', ['The tide is <b>out</b>.']],
    [
      'paragraphs apart by blank lines, their own line breaks kept',
      'One.\n  Still one.\n\n  Two.\r\n \r\n\n\nThree.\n',
      ['One.\n  Still one.', '  Two.', 'Three.\n'],
    ],
  ])(
    'SPW-1 SPW-51 shows %s as text, each in the direction of its script',
    (_name, text, paragraphs) => {
      render(<Passage passage={passage(1, text)} />);
      const shown = within(article('Passage 1')).getAllByRole('paragraph');
      expect(shown.map((paragraph) => paragraph.textContent)).toEqual(
        paragraphs,
      );
      shown.forEach((paragraph) => {
        expect(paragraph).toHaveAttribute('dir', 'auto');
      });
    },
  );

  it('SPW-1 heads the passage with its title when it has one', () => {
    render(<Passage passage={{ ...passage(2, 'x'), title: 'The Reef' }} />);
    expect(
      within(article('The Reef')).getByRole('heading', { name: 'The Reef' }),
    ).toHaveAttribute('dir', 'auto');
  });

  it('SPW-118 pictures that arrive on an open page load under a boundary of their own, which holds the place of a line', async () => {
    const asking = { storyId: STORY, ownerTag: OWNER, disabled: false };
    const element = (data: Parameters<typeof Passage>[0]['passage']) => (
      <Suspense fallback={<p>Loading the route</p>}>
        <Passage passage={data} asking={asking} />
      </Suspense>
    );
    const bare = passage(1, 'One.');
    const { rerender, container } = render(element(bare), {
      wrapper: queryWrapper(scopedQueryClient()),
    });
    rerender(
      element({
        ...bare,
        pictures: [
          {
            number: 1,
            shape: 'square',
            title: 'The gate',
            state: 'offered',
            canAsk: true,
          },
        ],
      }),
    );
    expect(screen.queryByText('Loading the route')).not.toBeInTheDocument();
    expect(screen.getByText('One.')).toBeVisible();
    expect(container.querySelector('div.min-h-11[aria-hidden]')).not.toBeNull();
    await screen.findByRole('button', { name: 'The gate' });
    expect(container.querySelector('div.min-h-11[aria-hidden]')).toBeNull();
  });

  // Not built: Story Play reports no language.
  it.todo('SPW-81 names the language of its text');

  it.each([
    ['erased', 'This passage has been erased.'],
    ['corrupt', 'This passage could not be read.'],
  ] as const)('SPW-53 never shows %s content as empty', (content, words) => {
    render(<Passage passage={{ ...passage(1, ''), content }} />);
    expect(screen.getByText(words)).toBeInTheDocument();
  });
});
