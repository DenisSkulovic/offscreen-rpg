import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from './pagination';

describe('Pagination', () => {
  it('DS-30 uses anchor links with aria-current on the active page', () => {
    render(
      <Pagination>
        <PaginationContent>
          <PaginationItem>
            <PaginationLink href="/ledger/1">1</PaginationLink>
          </PaginationItem>
          <PaginationItem>
            <PaginationLink href="/ledger/2" isActive>
              2
            </PaginationLink>
          </PaginationItem>
        </PaginationContent>
      </Pagination>,
    );

    const active = screen.getByRole('link', { name: '2' });
    expect(active.tagName).toBe('A');
    expect(active).toHaveAttribute('href', '/ledger/2');
    expect(active).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: '1' })).not.toHaveAttribute(
      'aria-current',
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('DS-30 and DS-45 keep the current mark on the link element of the caller', () => {
    render(
      <PaginationLink
        isActive
        render={
          <a href="/ledger/2" data-router="">
            2
          </a>
        }
      />,
    );
    const link = screen.getByRole('link', { name: '2' });
    expect(link).toHaveAttribute('data-router');
    expect(link).toHaveAttribute('aria-current', 'page');
    expect(link).toHaveAttribute('data-slot', 'pagination-link');
  });

  it('DS-30 the previous and next pages are named links', () => {
    render(
      <>
        <PaginationPrevious href="/ledger/1" />
        <PaginationNext href="/ledger/3" />
      </>,
    );
    const previous = screen.getByRole('link', { name: 'Go to previous page' });
    expect(previous).toHaveAttribute('href', '/ledger/1');
    expect(previous).toHaveTextContent('Previous');
    const next = screen.getByRole('link', { name: 'Go to next page' });
    expect(next).toHaveAttribute('href', '/ledger/3');
    expect(next).toHaveTextContent('Next');
  });

  it.fails('DS-60 the current page is no link', () => {
    render(
      <PaginationLink href="/ledger/2" isActive>
        2
      </PaginationLink>,
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
