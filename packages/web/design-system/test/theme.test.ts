// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(
  new URL('../src/styles/theme.css', import.meta.url),
  'utf8',
);
const componentDir = new URL('../src/components/', import.meta.url);
const componentSources = readdirSync(componentDir).map((file) =>
  readFileSync(new URL(file, componentDir), 'utf8'),
);

const SURFACES = [
  'background',
  'card',
  'popover',
  'primary',
  'secondary',
  'muted',
  'accent',
  'destructive',
  'success',
  'warning',
  'info',
] as const;
const SINGLES = ['border', 'input', 'ring', 'link'] as const;
const ROLES = [
  ...SURFACES,
  ...SURFACES.map((s) =>
    s === 'background' ? 'foreground' : `${s}-foreground`,
  ),
  ...SINGLES,
];

function block(selectorStart: string): string {
  const start = css.indexOf(selectorStart);
  if (start < 0) {
    return '';
  }
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i += 1) {
    if (css[i] === '{') {
      depth += 1;
    }
    if (css[i] === '}' && (depth -= 1) === 0) {
      return css.slice(start, i + 1);
    }
  }
  return '';
}

function variables(text: string): Record<string, string> {
  return Object.fromEntries(
    [...text.matchAll(/--([a-z-]+):\s*([^;]+);/g)].map((m) => [
      m[1],
      m[2]!.trim(),
    ]),
  );
}

const lightBlock = css.slice(0, css.indexOf('@media'));
const light = variables(lightBlock);
const darkBlock = block('@media (prefers-color-scheme: dark)');
const dark = { ...light, ...variables(darkBlock) };

function luminance(hex: string): number {
  const channels = [1, 3, 5].map(
    (i) => parseInt(hex.slice(i, i + 2), 16) / 255,
  );
  const [r, g, b] = channels.map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const schemes = { light, dark };

describe('semantic tokens', () => {
  it('DS-1 defines every semantic color role and exposes it as a Tailwind color', () => {
    const inline = block('@theme inline');
    for (const role of ROLES) {
      expect(light[role], role).toMatch(/^#[0-9a-f]{6}$/i);
      expect(inline).toContain(`--color-${role}: var(--${role});`);
    }
  });

  it('DS-2 defines the radius scale and the font family as tokens', () => {
    expect(light.radius).toBeDefined();
    const inline = block('@theme inline');
    for (const size of ['sm', 'md', 'lg', 'xl']) {
      expect(inline).toContain(`--radius-${size}:`);
    }
    expect(block('@theme {')).toContain('--font-sans:');
  });

  it.fails(
    'DS-3 components use no raw color, palette color or arbitrary color value (not built: modal backdrops use bg-black)',
    () => {
      const raw =
        /#[0-9a-f]{3,8}\b|\b(rgb|rgba|hsl|hsla|oklch|oklab|lab|lch)\(|\b(bg|text|border|ring|outline|fill|stroke|from|to|via|shadow|decoration|accent|caret)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)\b/i;
      for (const source of componentSources) {
        expect(source).not.toMatch(raw);
      }
    },
  );
});

describe('color schemes', () => {
  it('DS-4 has a dark scheme with the same roles, following prefers-color-scheme', () => {
    expect(darkBlock).not.toBe('');
    for (const role of ROLES) {
      expect(variables(darkBlock)[role], role).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('DS-5 sets color-scheme in each scheme', () => {
    expect(lightBlock).toMatch(/color-scheme:\s*light/);
    expect(darkBlock).toMatch(/color-scheme:\s*dark/);
  });

  for (const [name, tokens] of Object.entries(schemes)) {
    it(`DS-6 text roles reach 4.5:1 on their surfaces in the ${name} scheme`, () => {
      for (const surface of SURFACES) {
        const fg =
          surface === 'background' ? 'foreground' : `${surface}-foreground`;
        expect(
          contrast(tokens[fg]!, tokens[surface]!),
          `${fg} on ${surface}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
      for (const fg of ['foreground', 'muted-foreground', 'link']) {
        for (const surface of ['background', 'card', 'popover']) {
          expect(
            contrast(tokens[fg]!, tokens[surface]!),
            `${fg} on ${surface}`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    it(`DS-7 input and ring reach 3:1 against surfaces in the ${name} scheme`, () => {
      for (const role of ['input', 'ring']) {
        for (const surface of ['background', 'card', 'popover']) {
          expect(
            contrast(tokens[role]!, tokens[surface]!),
            `${role} on ${surface}`,
          ).toBeGreaterThanOrEqual(3);
        }
      }
    });
  }
});

describe('display preferences', () => {
  it.fails(
    'DS-9 components size text and text containers in rem or em, never fixed pixels (not built)',
    () => {
      for (const source of componentSources) {
        expect(source).not.toMatch(
          /\b(text|h|min-h|max-h|w|min-w|max-w|size|leading)-\[\d+(\.\d+)?px\]/,
        );
      }
    },
  );

  it.fails(
    'DS-10 has a high-contrast variant for prefers-contrast and the root setting (not built)',
    () => {
      expect(css).toContain('@media (prefers-contrast: more)');
      expect(css).toContain('[data-contrast="more"]');
    },
  );

  it('DS-11 gates every component animation and transition on reduced motion', () => {
    for (const source of componentSources) {
      const tokens =
        source.match(/[\w:\-[\]=&*()."'/]*(animate-|transition)[\w\-[\]]*/g) ??
        [];
      for (const token of tokens) {
        if (/animate-none|transition-none/.test(token)) {
          continue;
        }
        expect(token).toMatch(/motion-safe:/);
      }
    }
  });

  it.fails('DS-11 honors the root motion setting (not built)', () => {
    expect(css).toContain('[data-motion="reduce"]');
  });

  it.fails(
    'DS-12 hides decorative scenery when the root turns art off (not built)',
    () => {
      expect(css).toMatch(/\[data-art="off"\][^{]*\[data-scenery\]/);
    },
  );

  it.fails(
    'DS-13 lets an explicit root scheme override prefers-color-scheme (not built)',
    () => {
      expect(css).toContain('[data-theme="dark"]');
      expect(css).toContain('[data-theme="light"]');
    },
  );
});

describe('forced colors', () => {
  it('DS-14 keeps the focus outline in system colors', () => {
    expect(block('@layer base')).toMatch(
      /@media \(forced-colors: active\)[\s\S]*outline-color:\s*Highlight/,
    );
  });

  it.fails(
    'DS-14 keeps checked and selected states visible in forced colors (not built)',
    () => {
      const toggles = ['checkbox.tsx', 'radio-group.tsx', 'switch.tsx'].map(
        (file) => readFileSync(new URL(file, componentDir), 'utf8'),
      );
      for (const source of toggles) {
        expect(source).toContain('forced-colors:');
      }
    },
  );
});

describe('atmosphere isolation', () => {
  it.fails(
    'DS-15 defines ambience tokens that no primitive reads (not built)',
    () => {
      expect(css).toMatch(/--ambience-[a-z-]+:/);
    },
  );
});
