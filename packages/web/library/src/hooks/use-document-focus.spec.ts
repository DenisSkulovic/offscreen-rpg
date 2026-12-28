import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useDocumentFocus } from './use-document-focus';

/** The list's link of one document, as the tree renders it. */
function listed(documentId: string) {
  const item = document.createElement('li');
  item.dataset.document = documentId;
  const link = document.createElement('a');
  link.href = '#';
  item.append(link);
  document.body.append(item);
  return link;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('the focus and the opened document', () => {
  it('LW-39 leaves the focus alone when another passage closes the document', () => {
    const link = listed('a');
    const initialProps: { passage: number; open: string | undefined } = {
      passage: 2,
      open: 'a',
    };
    const { rerender } = renderHook(
      ({ passage, open }: typeof initialProps) =>
        useDocumentFocus(passage, open),
      { initialProps },
    );
    rerender({ passage: 1, open: undefined });
    expect(link).not.toHaveFocus();
  });
});
