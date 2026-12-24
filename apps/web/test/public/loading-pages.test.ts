import { readdirSync } from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { createElement, type ComponentType } from 'react';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

const app = path.resolve(__dirname, '../../app');
// The operator area's loading page belongs to admin-web (README, known gaps).
const files = readdirSync(app, { recursive: true, encoding: 'utf8' }).filter(
  (file) =>
    /\/loading(\.dev)?\.tsx$/.test(file) && !file.startsWith('(control)'),
);
const loadingPage = z.object({
  default: z.custom<ComponentType>((value) => typeof value === 'function'),
});

// Loaded here, so that no case's time includes loading them.
const pages = await Promise.all(
  files.map(async (file) => {
    const loaded = loadingPage.parse(await import(path.join(app, file)));
    return [file, loaded.default] as const;
  }),
);

describe('loading pages of the signed-in area', () => {
  it.each(pages)(
    'WEB-66 %s has one main region and one level-one heading',
    (_file, page) => {
      render(createElement(page));
      expect(screen.getAllByRole('main')).toHaveLength(1);
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    },
  );
});
