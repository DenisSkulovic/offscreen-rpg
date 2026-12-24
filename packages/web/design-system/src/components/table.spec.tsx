import { type ComponentProps } from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './table';
import { must } from '../../test/must';

describe('Table', () => {
  it('DS-20 renders native table markup with header and body cells', () => {
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Alice</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    const table = screen.getByRole('table');
    expect(table).toHaveAttribute('data-slot', 'table');
    expect(screen.getByText('Name').tagName).toBe('TH');
    expect(screen.getByText('Alice').tagName).toBe('TD');
    expect(table.querySelector('thead')).toBeTruthy();
    expect(table.querySelector('tbody')).toBeTruthy();
    expect(table.querySelector('tr')).toBeTruthy();
  });

  describe('DS-51 as its place changes', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    /** The browser's part: it measures the container and says when a size changed. */
    function measured(props: ComponentProps<typeof Table> = {}) {
      const disconnect = vi.fn();
      let tell: () => void = vi.fn();
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(callback: () => void) {
            tell = callback;
          }
          observe = vi.fn();
          disconnect = disconnect;
        },
      );
      const view = render(
        <>
          <Table {...props}>
            <TableCaption>Supplies</TableCaption>
          </Table>
          <p id="own-name">Harbor</p>
        </>,
      );
      const container = must(view.container.firstElementChild);
      const resize = (content: number, place: number) => {
        vi.spyOn(container, 'scrollWidth', 'get').mockReturnValue(content);
        vi.spyOn(container, 'clientWidth', 'get').mockReturnValue(place);
        act(tell);
      };
      return { ...view, resize, disconnect };
    }

    it('DS-51 the container is a named stop for Tab only while the table is wider', () => {
      const { resize } = measured();
      resize(200, 200);
      expect(screen.queryByRole('region')).not.toBeInTheDocument();
      resize(300, 200);
      expect(screen.getByRole('region', { name: 'Supplies' })).toHaveAttribute(
        'tabindex',
        '0',
      );
      resize(200, 200);
      expect(screen.queryByRole('region')).not.toBeInTheDocument();
    });

    it('DS-51 the container takes the name the caller points at', () => {
      const { resize } = measured({
        id: 'ledger',
        'aria-labelledby': 'own-name',
      });
      resize(300, 200);
      expect(screen.getByRole('region', { name: 'Harbor' })).toBeVisible();
      expect(screen.getByRole('table')).toHaveAttribute('id', 'ledger');
    });

    it('DS-51 stops measuring when the table leaves', () => {
      const { unmount, disconnect } = measured();
      unmount();
      expect(disconnect).toHaveBeenCalledTimes(1);
    });
  });
});
