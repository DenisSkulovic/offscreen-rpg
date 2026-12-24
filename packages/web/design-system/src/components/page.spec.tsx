import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button } from './button';
import { Page, PageHeader } from './page';

describe('Page', () => {
  it.each([
    ['form', 'max-w-xl'],
    ['prose', 'max-w-prose'],
    ['wide', 'max-w-5xl'],
  ] as const)('DS-46 is the main of the page, %s wide', (width, limit) => {
    render(
      <Page width={width} aria-label="Coast">
        Text
      </Page>,
    );
    expect(screen.getByRole('main', { name: 'Coast' })).toHaveClass(limit);
  });

  it('DS-46 leaves a full page without a width limit', () => {
    render(<Page width="full">Text</Page>);
    expect(screen.getByRole('main').className).not.toContain('max-w-');
  });
});

describe('PageHeader', () => {
  it('DS-47 holds the h1 with its description and actions', () => {
    render(
      <PageHeader
        title="My stories"
        description="Everything you have started."
        actions={<Button>New story</Button>}
      />,
    );
    const header = within(screen.getByRole('banner'));
    expect(
      header.getByRole('heading', { level: 1, name: 'My stories' }),
    ).toBeVisible();
    expect(header.getByText('Everything you have started.')).toBeVisible();
    expect(header.getByRole('button', { name: 'New story' })).toBeVisible();
  });

  it('DS-47 leaves no empty place for a missing description or actions', () => {
    render(<PageHeader title="My stories" />);
    expect(screen.getByRole('banner')).toHaveTextContent(/^My stories$/);
    expect(screen.getByRole('banner').querySelector('p')).toBeNull();
    expect(
      screen
        .getByRole('banner')
        .querySelector('[data-slot="page-header-actions"]'),
    ).toBeNull();
  });

  it.each([null, false])(
    'DS-47 leaves no empty place for a description and actions of %s',
    (missing) => {
      render(
        <PageHeader
          title="My stories"
          description={missing}
          actions={missing}
        />,
      );
      const header = screen.getByRole('banner');
      expect(
        header.querySelector('[data-slot="page-header-description"]'),
      ).toBeNull();
      expect(
        header.querySelector('[data-slot="page-header-actions"]'),
      ).toBeNull();
    },
  );
});
