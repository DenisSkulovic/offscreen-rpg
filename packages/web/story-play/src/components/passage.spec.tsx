import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { passage } from '../../test/fixtures/story';
import { Passage } from './passage';

const article = (name: string) => screen.getByRole('article', { name });

describe('Passage', () => {
  it('SPW-1 SPW-45 shows the text as text, with the illustration below it', () => {
    render(
      <Passage
        passage={passage(1, 'The tide is <b>out</b>.')}
        illustration={<p>picture</p>}
      />,
    );
    const text = within(article('Passage 1')).getByText(
      'The tide is <b>out</b>.',
    );
    expect(
      text.compareDocumentPosition(screen.getByText('picture')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('SPW-1 heads the passage with its title when it has one', () => {
    render(<Passage passage={{ ...passage(2, 'x'), title: 'The Reef' }} />);
    expect(
      within(article('The Reef')).getByRole('heading', { name: 'The Reef' }),
    ).toBeInTheDocument();
  });

  it.each([
    ['erased', 'This passage has been erased.'],
    ['corrupt', 'This passage could not be read.'],
  ] as const)('SPW-1 never shows %s content as empty', (content, words) => {
    render(<Passage passage={{ ...passage(1, ''), content }} />);
    expect(screen.getByText(words)).toBeInTheDocument();
  });
});
