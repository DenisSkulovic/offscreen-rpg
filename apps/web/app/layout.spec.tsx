// @vitest-environment node
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import * as rootLayout from './layout';

describe('root layout', () => {
  it('WEB-31 the root document is in English', () => {
    const html = rootLayout.default({ children: null });
    expect(html.type).toBe('html');
    expect(
      z.object({ lang: z.string().optional() }).parse(html.props).lang,
    ).toBe('en');
  });

  it('WEB-32 the root title template names Storyhand', () => {
    const template = rootLayout.metadata.title;
    expect(JSON.stringify(template)).toContain('Storyhand');
  });

  it('WEB-33 the viewport does not restrict zooming', () => {
    // The layout declares no viewport export; if one appears it must be an object.
    const viewport = z
      .record(z.string(), z.unknown())
      .optional()
      .parse('viewport' in rootLayout ? rootLayout.viewport : undefined);
    expect(viewport?.maximumScale).toBeUndefined();
    expect(viewport?.userScalable).not.toBe(false);
  });

  // Display settings, observable only on a running server: moves to the built-server suite
  // (test/server) when it is built, after AN-54.
  it.todo(
    'WEB-50 the first HTML of every page carries the signed-in person display settings as root settings',
  );
});
