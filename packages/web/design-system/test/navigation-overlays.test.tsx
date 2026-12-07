import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../src/components/alert-dialog';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '../src/components/breadcrumb';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../src/components/collapsible';
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
} from '../src/components/pagination';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '../src/components/sheet';
import { Button } from '../src/components/button';

describe('Breadcrumb navigation', () => {
  it('renders trail hrefs and marks the current page without a link', () => {
    render(
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="/vvardenfell">Vvardenfell</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Balmora</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>,
    );

    expect(screen.getByRole('link', { name: 'Vvardenfell' })).toHaveAttribute(
      'href',
      '/vvardenfell',
    );
    const current = screen.getByText('Balmora');
    expect(current).toHaveAttribute('aria-current', 'page');
    expect(current.tagName).toBe('SPAN');
  });
});

describe('Pagination', () => {
  it('uses anchor links with aria-current on the active page', () => {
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
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('Alert dialog cancel', () => {
  it('does not run the confirm command when cancel is chosen', async () => {
    const onConfirm = vi.fn();
    render(
      <AlertDialog defaultOpen>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard draft</AlertDialogTitle>
            <AlertDialogDescription>
              Unsaved journal text will be removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={onConfirm}>
              Discard draft
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe('Sheet trigger and close', () => {
  it('opens from the trigger and dismisses via the named close control', async () => {
    render(
      <Sheet>
        <SheetTrigger render={<Button variant="outline" />}>
          Open panel
        </SheetTrigger>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Route chart</SheetTitle>
            <SheetDescription>Silt strider stops marked.</SheetDescription>
          </SheetHeader>
        </SheetContent>
      </Sheet>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Open panel' }));
    expect(screen.getByRole('heading', { name: 'Route chart' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(
      screen.queryByRole('heading', { name: 'Route chart' }),
    ).not.toBeInTheDocument();
  });
});

describe('Collapsible disclosure', () => {
  it('hides panel content when closed and shows it after the trigger is pressed', async () => {
    render(
      <Collapsible defaultOpen={false}>
        <CollapsibleTrigger render={<Button variant="outline" />}>
          Survey notes
        </CollapsibleTrigger>
        <CollapsibleContent>Hidden ledger lines</CollapsibleContent>
      </Collapsible>,
    );

    const trigger = screen.getByRole('button', { name: 'Survey notes' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Hidden ledger lines')).toBeVisible();
  });
});

describe('Alert dialog action className', () => {
  it('applies a state callback and leaves closure to the caller', async () => {
    const onConfirm = vi.fn();
    render(
      <AlertDialog defaultOpen>
        <AlertDialogContent>
          <AlertDialogTitle>Publish</AlertDialogTitle>
          <AlertDialogDescription>Publish the draft.</AlertDialogDescription>
          <AlertDialogAction
            className={(state) => (state.disabled ? 'is-off' : 'is-on')}
            onClick={onConfirm}
          >
            Confirm
          </AlertDialogAction>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const action = screen.getByRole('button', { name: 'Confirm' });
    expect(action).toHaveClass('is-on');
    await userEvent.click(action);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });
});
