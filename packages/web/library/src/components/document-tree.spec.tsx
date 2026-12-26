import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  ARCHIVE,
  entry,
  GONE,
  KEPT,
  STORY,
  V1,
  V2,
} from '../../test/fixtures/archive';
import { DocumentTree } from './document-tree';

describe('document tree', () => {
  it('LW-25 LW-26 nests the documents under the folders of their paths, each with its own address, one at hand marked', () => {
    render(
      <DocumentTree
        storyId={STORY}
        passage={2}
        open={undefined}
        documents={[
          entry(KEPT, 'notes/people/a.txt'),
          { ...entry(GONE, 'notes/b.txt', V1), atHand: true },
        ]}
      />,
    );
    const [notes] = screen.getAllByRole('listitem');
    expect(notes).toHaveTextContent('notes/people/a.txtb.txt (at hand)');
    expect(
      screen.getAllByRole('link').map((link) => link.getAttribute('href')),
    ).toEqual([
      `${ARCHIVE}?passage=2&document=${KEPT}&version=${V2}`,
      `${ARCHIVE}?passage=2&document=${GONE}&version=${V1}`,
    ]);
    expect(screen.getByRole('link', { name: 'b.txt (at hand)' })).toBeVisible();
  });

  it('LW-33 shows each name in its own direction, apart from the words beside it', () => {
    render(
      <DocumentTree
        storyId={STORY}
        passage={2}
        open={undefined}
        documents={[{ ...entry(KEPT, 'أماكن/قلعة.txt'), atHand: true }]}
      />,
    );
    expect(screen.getByText('أماكن/')).toHaveAttribute('dir', 'auto');
    expect(screen.getByText('قلعة.txt')).toHaveAttribute('dir', 'auto');
  });

  it('LW-32 marks only the open document as current', () => {
    render(
      <DocumentTree
        storyId={STORY}
        passage={2}
        open={{ documentId: KEPT, versionId: V1 }}
        documents={[entry(KEPT, 'a.txt'), entry(GONE, 'b.txt')]}
      />,
    );
    expect(screen.getByRole('link', { name: 'a.txt' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(screen.getByRole('link', { name: 'b.txt' })).not.toHaveAttribute(
      'aria-current',
    );
  });
});
