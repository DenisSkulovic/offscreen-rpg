import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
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
});
