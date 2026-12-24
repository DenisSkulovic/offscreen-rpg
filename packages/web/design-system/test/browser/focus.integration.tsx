import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import { FirstRead, NextPage } from '../../src';

afterEach(cleanup);

function LastPage() {
  const [hasNextPage, setHasNextPage] = useState(true);
  const listRef = useRef<HTMLHeadingElement>(null);
  return (
    <>
      <h2 ref={listRef} tabIndex={-1}>
        Stories
      </h2>
      <NextPage
        read={{
          hasNextPage,
          isFetchingNextPage: false,
          isFetchNextPageError: false,
          fetchNextPage: () => {
            setHasNextPage(false);
            return Promise.resolve({ hasNextPage: false });
          },
        }}
        label="More"
        failure="More could not be loaded."
        listRef={listRef}
      />
    </>
  );
}

it('DS-53 the last page, asked for by keyboard, gives the focus to the list', async () => {
  render(<LastPage />);
  await userEvent.tab();
  await userEvent.keyboard('{Enter}');
  await waitFor(() => {
    expect(screen.getByRole('heading')).toHaveFocus();
  });
  expect(screen.queryByRole('button')).toBeNull();
});

function StartsOver() {
  const [failed, setFailed] = useState(true);
  return (
    <FirstRead
      failed={failed}
      title="The story could not be loaded."
      onRetry={() => {
        setFailed(false);
        return Promise.resolve();
      }}
      retrying={!failed}
    >
      <p>Loading</p>
    </FirstRead>
  );
}

it('DS-54 Try again keeps the focus while the read starts over', async () => {
  render(<StartsOver />);
  const again = screen.getByRole('button', { name: 'Try again' });
  await userEvent.click(again);
  expect(again).toHaveAttribute('aria-disabled', 'true');
  expect(again).toHaveFocus();
});
