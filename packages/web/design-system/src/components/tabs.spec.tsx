import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs';

describe('Tabs', () => {
  it('DS-20 DS-34 shows the chosen view alone, and a function className receives the state', async () => {
    render(
      <Tabs defaultValue="journal">
        <TabsList aria-label="Views">
          <TabsTrigger
            value="journal"
            className={({ active }) => (active ? 'chosen' : 'other')}
          >
            Journal
          </TabsTrigger>
          <TabsTrigger value="map">Map</TabsTrigger>
        </TabsList>
        <TabsContent value="journal">Day 3</TabsContent>
        <TabsContent value="map">The old bridge</TabsContent>
      </Tabs>,
    );
    const journal = screen.getByRole('tab', { name: 'Journal' });
    expect(journal).toHaveClass('chosen');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Day 3');

    await userEvent.click(screen.getByRole('tab', { name: 'Map' }));
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent(
      'Map',
    );
    expect(journal).toHaveClass('other');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('The old bridge');
  });
});
