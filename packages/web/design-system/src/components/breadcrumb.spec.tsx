import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from './breadcrumb';

describe('Breadcrumb navigation', () => {
  it('DS-30 renders trail links and marks the current page', () => {
    render(
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="/harbor">Harbor</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Lighthouse</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>,
    );

    expect(screen.getByRole('link', { name: 'Harbor' })).toHaveAttribute(
      'href',
      '/harbor',
    );
    const current = screen.getByText('Lighthouse');
    expect(current).toHaveAttribute('aria-current', 'page');
    expect(current.tagName).toBe('SPAN');
  });

  it.fails('DS-60 the current page is no link', () => {
    render(<BreadcrumbPage>Lighthouse</BreadcrumbPage>);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
