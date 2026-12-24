import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ControlSection } from './control-section';

describe('ControlSection', () => {
  it.each([2, 3] as const)(
    'ADW-27 is a region named by its level %i heading',
    (level) => {
      render(
        <ControlSection title="Freeze" level={level}>
          content
        </ControlSection>,
      );
      const region = screen.getByRole('region', { name: 'Freeze' });
      expect(region).toHaveTextContent('content');
      expect(
        within(region).getByRole('heading', { level, name: 'Freeze' }),
      ).toBeInTheDocument();
    },
  );
});
