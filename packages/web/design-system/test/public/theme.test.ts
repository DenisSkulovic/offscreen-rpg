// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { must } from '../must';

const css = readFileSync(
  new URL('../../src/styles/theme.css', import.meta.url),
  'utf8',
);
const componentDir = new URL('../../src/components/', import.meta.url);
const componentSource = (file: string) =>
  readFileSync(new URL(file, componentDir), 'utf8');
const componentSources = readdirSync(componentDir)
  .filter((file) => !file.includes('.spec.'))
  .map(componentSource);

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
const foregroundOf = (surface: string) =>
  surface === 'background' ? 'foreground' : `${surface}-foreground`;
const ROLES = [
  ...SURFACES,
  ...SURFACES.map(foregroundOf),
  'border',
  'input',
  'ring',
  'link',
];
const READING_SURFACES = ['background', 'card', 'popover'];

/** The first `{...}` block after `start` in `text`, including its header. */
function block(text: string, start: string): string {
  const at = text.indexOf(start);
  if (at < 0) {
    return '';
  }
  let depth = 0;
  for (let i = text.indexOf('{', at); i < text.length; i += 1) {
    if (text[i] === '{') {
      depth += 1;
    }
    if (text[i] === '}' && (depth -= 1) === 0) {
      return text.slice(at, i + 1);
    }
  }
  return '';
}

/** Custom properties declared directly in a block, not in its nested blocks. */
function ownVariables(text: string): Record<string, string> {
  const body = text.slice(text.indexOf('{') + 1, -1);
  let flat = '';
  let depth = 0;
  for (const ch of body) {
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
    } else if (depth === 0) {
      flat += ch;
    }
  }
  return Object.fromEntries(
    [...flat.matchAll(/--([a-z-]+):\s*([^;]+);/g)].map(
      (m): [string, string] => [must(m[1]), must(m[2]).trim()],
    ),
  );
}

const root = block(css, ':root {');
const darkBlock = block(root, '@variant dark');
const light = ownVariables(root);
const dark = { ...light, ...ownVariables(darkBlock) };
const lightHighContrast = {
  ...light,
  ...ownVariables(block(root, '@variant high-contrast')),
};
const darkHighContrast = {
  ...dark,
  ...ownVariables(block(darkBlock, '@variant high-contrast')),
};
const schemes = { light, dark };
const highContrastSchemes = {
  'light high-contrast': lightHighContrast,
  'dark high-contrast': darkHighContrast,
};

function luminance(hex: string): number {
  const channel = (start: number) => {
    const c = parseInt(hex.slice(start, start + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function expectContrast(
  tokens: Record<string, string>,
  pairs: [string, string][],
  minimum: number,
) {
  for (const [fg, bg] of pairs) {
    expect(
      contrast(must(tokens[fg], fg), must(tokens[bg], bg)),
      `${fg} on ${bg}`,
    ).toBeGreaterThanOrEqual(minimum);
  }
}

const textPairs: [string, string][] = [
  ...SURFACES.map((s): [string, string] => [foregroundOf(s), s]),
  ...['foreground', 'muted-foreground', 'link'].flatMap((fg) =>
    READING_SURFACES.map((s): [string, string] => [fg, s]),
  ),
];
const controlPairs: [string, string][] = ['input', 'ring'].flatMap((role) =>
  READING_SURFACES.map((s): [string, string] => [role, s]),
);

describe('semantic tokens', () => {
  it('DS-1 defines every semantic color role and exposes it as a Tailwind color', () => {
    const inline = block(css, '@theme inline');
    for (const role of [...ROLES, 'scrim']) {
      expect(light[role], role).toBeDefined();
      expect(inline).toContain(`--color-${role}: var(--${role});`);
    }
    for (const role of ROLES) {
      expect(light[role], role).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it("DS-1 removes Tailwind's own palette, so only the roles are colors", () => {
    expect(block(css, '@theme {')).toContain('--color-*: initial;');
  });

  it('DS-2 defines the radius scale and the font family as tokens', () => {
    expect(light.radius).toMatch(/rem$/);
    const inline = block(css, '@theme inline');
    for (const size of ['sm', 'md', 'lg', 'xl']) {
      expect(inline).toContain(`--radius-${size}:`);
    }
    expect(block(css, '@theme {')).toContain('--font-sans:');
  });

  it('DS-2 components use no raw color, palette color or arbitrary color value', () => {
    const raw =
      /#[0-9a-f]{3,8}\b|\b(rgb|rgba|hsl|hsla|oklch|oklab|lab|lch)\(|\b(bg|text|border|ring|outline|fill|stroke|from|to|via|shadow|decoration|accent|caret)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)\b/i;
    for (const source of componentSources) {
      expect(source).not.toMatch(raw);
    }
  });
});

describe('color schemes', () => {
  it('DS-4 has a dark scheme with the same roles, following prefers-color-scheme', () => {
    for (const role of [...ROLES, 'scrim']) {
      expect(ownVariables(darkBlock)[role], role).toBeDefined();
    }
    const variant = block(css, '@custom-variant dark');
    expect(variant).toContain('@media (prefers-color-scheme: dark)');
  });

  it('DS-4 sets color-scheme in each scheme', () => {
    expect(light['color-scheme' as string] ?? root).toMatch(
      /color-scheme:\s*light/,
    );
    expect(darkBlock).toMatch(/color-scheme:\s*dark/);
  });

  for (const [name, tokens] of Object.entries({
    ...schemes,
    ...highContrastSchemes,
  })) {
    it(`DS-6 text roles reach 4.5:1 on their surfaces in the ${name} scheme`, () => {
      expectContrast(tokens, textPairs, 4.5);
    });

    it(`DS-6 input and ring reach 3:1 against surfaces in the ${name} scheme`, () => {
      expectContrast(tokens, controlPairs, 3);
    });
  }
});

describe('display preferences', () => {
  it('DS-9 components size text and text containers in rem or em, never fixed pixels', () => {
    for (const source of componentSources) {
      expect(source).not.toMatch(
        /\b(text|h|min-h|max-h|w|min-w|max-w|size|leading|p|px|py|rounded)-\[\d+(\.\d+)?px\]/,
      );
    }
  });

  it('DS-8 DS-10 follows prefers-contrast and the root setting', () => {
    const variant = block(css, '@custom-variant high-contrast');
    expect(variant).toContain("[data-contrast='more']");
    expect(variant).toContain('@media (prefers-contrast: more)');
  });

  for (const [name, tokens] of Object.entries(highContrastSchemes)) {
    it(`DS-10 border reaches 3:1 and muted text 7:1 in the ${name} scheme`, () => {
      expectContrast(
        tokens,
        READING_SURFACES.map((s): [string, string] => ['border', s]),
        3,
      );
      expectContrast(
        tokens,
        [...READING_SURFACES, 'muted'].map((s): [string, string] => [
          'muted-foreground',
          s,
        ]),
        7,
      );
    });
  }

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

  it('DS-8 DS-11 stops animation and transition under the root motion setting', () => {
    const rule = block(css, "[data-motion='reduce'] *");
    expect(rule).toMatch(/animation:\s*none !important/);
    expect(rule).toMatch(/transition:\s*none !important/);
  });

  it('DS-8 DS-12 hides decorative scenery when the root turns art off', () => {
    expect(block(css, "[data-art='off'] [data-scenery]")).toMatch(
      /display:\s*none !important/,
    );
  });

  it('DS-8 DS-4 lets an explicit root scheme override prefers-color-scheme', () => {
    const variant = block(css, '@custom-variant dark');
    expect(variant).toContain("[data-theme='dark']");
    expect(variant).toContain(":not([data-theme='light']");
  });
});

describe('forced colors', () => {
  it('DS-14 keeps the focus outline in system colors', () => {
    expect(block(css, '@layer base')).toMatch(
      /@media \(forced-colors: active\)[\s\S]*outline-color:\s*Highlight/,
    );
  });

  it('DS-14 keeps checked and selected states visible in forced colors', () => {
    for (const file of ['checkbox.tsx', 'radio-group.tsx', 'switch.tsx']) {
      expect(componentSource(file), file).toMatch(
        /forced-colors:[\w:-]*(bg|border)-\[(Highlight|CanvasText)\]/,
      );
    }
  });
});

const AMBIENCE = ['base', 'second', 'light', 'veil', 'pattern', 'tint'];

describe('atmosphere isolation', () => {
  it('DS-15 defines ambience tokens that no primitive reads', () => {
    for (const token of AMBIENCE) {
      expect(light[`ambience-${token}`]).toBeDefined();
    }
    for (const source of componentSources) {
      expect(source).not.toContain('ambience');
    }
  });

  it('DS-82 the ambience tokens cover surroundings, light, veil, pattern and tint, and show nothing unset', () => {
    const inline = block(css, '@theme inline');
    for (const token of AMBIENCE) {
      const unset = token === 'pattern' ? 'none' : 'transparent';
      expect(light[`ambience-${token}`], token).toBe(unset);
      expect(inline).toContain(
        token === 'pattern'
          ? '--background-image-ambience-pattern: var(--ambience-pattern);'
          : `--color-ambience-${token}: var(--ambience-${token});`,
      );
    }
    expect(Object.keys(light).filter((r) => r.startsWith('ambience'))).toEqual(
      AMBIENCE.map((token) => `ambience-${token}`),
    );
  });

  it('DS-82 has a still pattern of its own for each texture', () => {
    const patterns = ['grainy', 'rough', 'organic'].map((texture) => {
      const rule = block(css, `[data-texture='${texture}']`);
      expect(rule, texture).toMatch(/--ambience-pattern:\s*[a-z-]*gradient\(/);
      expect(rule).not.toMatch(/animation|transition/);
      return rule.slice(rule.indexOf('{'));
    });
    expect(new Set(patterns).size).toBe(patterns.length);
  });
});

const TONES = [
  'plain',
  'red',
  'amber',
  'green',
  'teal',
  'blue',
  'violet',
] as const;
const PARTS = ['surface', 'border', 'sign'] as const;

/** `color-mix(in srgb, a, b share%)`, as the browser computes it. */
function mix(a: string, b: string, share: number): string {
  const channel = (start: number) =>
    Math.round(
      parseInt(a.slice(start, start + 2), 16) * (1 - share / 100) +
        parseInt(b.slice(start, start + 2), 16) * (share / 100),
    )
      .toString(16)
      .padStart(2, '0');
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

/** The surface of a tone as it rests and under the pointer. */
function surfacesOf(tokens: Record<string, string>, tone: string) {
  const share = must(
    /color-mix\(\s*in srgb,\s*var\(--tone-surface\),\s*var\(--tone-sign\) (\d+)%/.exec(
      css,
    )?.[1],
    'the mix under the pointer',
  );
  const rest = must(tokens[`tone-${tone}-surface`], `${tone} surface`);
  const sign = must(tokens[`tone-${tone}-sign`], `${tone} sign`);
  return [rest, mix(rest, sign, Number(share))];
}

describe('tones', () => {
  it('DS-72 gives each of seven tones colors of its own in every scheme', () => {
    for (const tokens of Object.values({
      ...schemes,
      ...highContrastSchemes,
    })) {
      for (const part of PARTS) {
        const colors = TONES.map((tone) =>
          must(tokens[`tone-${tone}-${part}`], `${tone} ${part}`),
        );
        expect(new Set(colors).size, part).toBe(TONES.length);
      }
    }
  });

  for (const [name, tokens] of Object.entries({
    ...schemes,
    ...highContrastSchemes,
  })) {
    const muted = name.endsWith('high-contrast') ? 7 : 4.5;
    it(`DS-77 DS-78 keeps text, sign and ring readable on every tone, ${name}`, () => {
      for (const tone of TONES) {
        for (const surface of surfacesOf(tokens, tone)) {
          const on = (role: string) =>
            contrast(must(tokens[role], role), surface);
          expect(on('foreground'), tone).toBeGreaterThanOrEqual(4.5);
          expect(on('muted-foreground'), tone).toBeGreaterThanOrEqual(muted);
          expect(on(`tone-${tone}-sign`), tone).toBeGreaterThanOrEqual(3);
          expect(on('ring'), tone).toBeGreaterThanOrEqual(3);
        }
      }
    });
  }

  it('DS-79 draws tone and glow only without forced colors and with art', () => {
    const drawn = block(css, '@media (forced-colors: none)');
    expect(drawn).toContain('[data-tone]');
    expect(drawn).toContain('[data-glow]');
    expect(drawn).toContain(":not([data-art='off'] *)");
    expect(css.replace(drawn, '')).not.toContain('box-shadow');
    expect(css).not.toMatch(
      /\[data-(tone|glow|slot='sign')\][^{]*data-scenery/,
    );
  });

  for (const [name, tokens] of Object.entries(highContrastSchemes)) {
    it(`DS-80 keeps the border of every tone at 3:1, ${name}`, () => {
      expectContrast(
        tokens,
        TONES.map((tone): [string, string] => [
          `tone-${tone}-border`,
          'background',
        ]),
        3,
      );
    });
  }

  it('DS-80 drops the glow where more contrast is asked for', () => {
    expect(block(css, '[data-glow]')).toMatch(
      /@variant high-contrast \{\s*box-shadow: none;/,
    );
  });

  it('DS-81 no other part uses the color of a tone', () => {
    const toneColors = Object.entries(light)
      .filter(([role]) => role.startsWith('tone-'))
      .map(([, color]) => color);
    expect(toneColors).toHaveLength(TONES.length * PARTS.length);
    for (const role of ['destructive', 'success', 'warning', 'info']) {
      expect(toneColors, role).not.toContain(light[role]);
    }
    const others = readdirSync(componentDir).filter(
      (file) =>
        !file.includes('.spec.') &&
        !['button.tsx', 'toned-item.tsx'].includes(file),
    );
    for (const file of others) {
      expect(componentSource(file), file).not.toMatch(
        /data-tone|--tone-|toneAttributes/,
      );
    }
  });
});
