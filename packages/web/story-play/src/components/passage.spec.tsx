import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { passage } from '../../test/fixtures/story';
import { Passage } from './passage';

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

  // Not built: Story Play reports neither a look nor a language.
  it.todo('SPW-57 keeps the look of the story, and of its scene');
  it.todo('SPW-81 names the language of its text');

  it.each([
    ['erased', 'This passage has been erased.'],
    ['corrupt', 'This passage could not be read.'],
  ] as const)('SPW-53 never shows %s content as empty', (content, words) => {
    render(<Passage passage={{ ...passage(1, ''), content }} />);
    expect(screen.getByText(words)).toBeInTheDocument();
  });
});
