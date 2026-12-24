import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OWNER_TAG } from '../../test/fixtures/api';
import { renderScoped } from '../../test/fixtures/render';
import { StoriesPage } from './stories-page';

describe('StoriesPage', () => {
  it('STW-2 heads the page and offers New story around whatever it holds', () => {
    renderScoped(
      <StoriesPage ownerTag={OWNER_TAG} title="Home">
        <p>Body</p>
      </StoriesPage>,
    );
    expect(
      screen.getByRole('heading', { level: 1, name: 'Home' }),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'New story' })).toHaveAttribute(
      'href',
      '/stories/new',
    );
    expect(screen.getByText('Body')).toBeVisible();
  });
});
