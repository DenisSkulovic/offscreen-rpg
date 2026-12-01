import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../presentation/contrast';
import type {
  ResolvedChoice,
  ResolvedPresentation,
} from '../presentation/types';
import { resolvePlayerPaint } from './player-paint';

const roles = (surface: string, ink: string, muted = ink) => ({
  surface,
  ink,
  muted,
  quiet: muted,
});

function fixture(
  over: Partial<ResolvedPresentation> = {},
): ResolvedPresentation {
  return {
    storyId: 'story-1',
    passageId: 'passage-1',
    applied: true,
    fallback: 'none',
    backdrop: { kind: 'solid', color: '#ffffff' },
    accent: '#1a4f8a',
    chrome: roles('#f4f7f5', '#14202b'),
    narrative: roles('#ffffff', '#14202b', '#3d4a55'),
    options: { ...roles('#f7f4ee', '#14202b', '#3d4a55'), edge: '#1a4f8a' },
    surface: '#ffffff',
    ink: '#14202b',
    muted: '#3d4a55',
    quiet: '#3d4a55',
    focus: '#1a4f8a',
    status: '#14202b',
    actionInk: '#ffffff',
    lighting: 'neutral',
    vignette: 0,
    texture: 'none',
    textureIntensity: 0,
    stage: 'open',
    typography: 'editorial',
    ambient: 'still',
    passageArrival: 'none',
    choices: [],
    media: [],
    rejected: [],
    ...over,
  };
}

const choice = (over: Partial<ResolvedChoice> = {}): ResolvedChoice => ({
  target: { kind: 'legacy', interactionId: 'i1', optionId: 'o1' },
  surface: 'outline',
  accent: '#1a4f8a',
  ink: '#14202b',
  muted: '#3d4a55',
  emphasis: 0.5,
  effect: 'none',
  ...over,
});

describe('resolvePlayerPaint', () => {
  it('null uses platform defaults on a plate', () => {
    expect(resolvePlayerPaint(null)).toEqual({
      presentation: null,
      style: {},
      surfaceMode: 'plate',
    });
  });

  it('opens a safe solid backdrop and keeps identity', () => {
    const input = fixture();
    const paint = resolvePlayerPaint(input);
    expect(paint.surfaceMode).toBe('open');
    expect(paint.presentation?.storyId).toBe('story-1');
    expect(paint.presentation?.passageId).toBe('passage-1');
  });

  it('plates gradient, light and texture backdrops and removes interference', () => {
    const grad = resolvePlayerPaint(
      fixture({
        backdrop: { kind: 'linear', css: 'linear-gradient(#000,#fff)' },
      }),
    );
    expect(grad.surfaceMode).toBe('plate');
    const lit = resolvePlayerPaint(
      fixture({
        lighting: 'radiant',
        vignette: 0.4,
        texture: 'grain-soft',
        textureIntensity: 0.5,
      }),
    );
    expect(lit.surfaceMode).toBe('plate');
    expect(lit.presentation).toMatchObject({
      lighting: 'neutral',
      vignette: 0,
      texture: 'none',
      textureIntensity: 0,
    });
  });

  it('plates and drops backdrop media, no art stays open', () => {
    const media = {
      id: 'm',
      assetRef: 'a',
      src: '/a.svg',
      width: 1,
      height: 1,
      description: null,
      slot: { kind: 'backdrop' as const },
      scale: 'wide' as const,
      crop: 'cover' as const,
      focalPoint: { x: 0.5, y: 0.5 },
      role: 'decorative' as const,
    };
    const paint = resolvePlayerPaint(fixture({ media: [media] }));
    expect(paint.surfaceMode).toBe('plate');
    expect(paint.presentation?.media).toEqual([]);
    expect(resolvePlayerPaint(fixture()).surfaceMode).toBe('open');
  });

  it('midgray text becomes pure black/white by measured contrast, tie black', () => {
    const mid = '#777777';
    const paint = resolvePlayerPaint(
      fixture({
        backdrop: { kind: 'solid', color: mid },
        narrative: roles(mid, '#808080'),
        ink: '#808080',
        muted: '#7a7a7a',
        quiet: '#7a7a7a',
      }),
    );
    const p = paint.presentation!;
    for (const c of [p.ink, p.muted, p.quiet, p.narrative.ink]) {
      expect(['#000000', '#ffffff']).toContain(c);
    }
    expect(contrastRatio(p.ink, p.narrative.surface)).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(paint.surfaceMode).toBe('plate');
  });

  it('focus stays >=3:1 on every surface regardless of fictional tone', () => {
    const p = resolvePlayerPaint(
      fixture({
        focus: '#fafafa',
        backdrop: { kind: 'solid', color: '#ffffff' },
      }),
    ).presentation!;
    for (const s of [
      p.narrative.surface,
      p.chrome.surface,
      p.options.surface,
      '#ffffff',
    ]) {
      expect(contrastRatio(p.focus, s)).toBeGreaterThanOrEqual(3);
    }
  });

  it('mixed light chrome and dark plates get a regional focus ring each', () => {
    const { style } = resolvePlayerPaint(
      fixture({
        focus: '#1a4f8a',
        stage: 'quiet-surface',
        chrome: roles('#f4f7f5', '#14202b'),
        narrative: roles('#1c2830', '#e7ece8', '#b7c4bc'),
        options: { ...roles('#1f2936', '#e7ece8', '#b7c4bc'), edge: '#ffffff' },
      }),
    );
    const vars = style as Record<string, string>;
    expect(
      contrastRatio(vars['--px-chrome-focus']!, '#f4f7f5'),
    ).toBeGreaterThanOrEqual(3);
    for (const surface of ['#1c2830', '#1f2936']) {
      expect(
        contrastRatio(vars['--px-focus']!, surface),
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it('low-contrast accent downgrades filled/luminous/quiet to outline, keeps target', () => {
    const target = {
      kind: 'campaign' as const,
      offerId: 'o',
      path: ['a', 'b'],
    };
    const p = resolvePlayerPaint(
      fixture({
        choices: [
          choice({ surface: 'filled', accent: '#f6f3ec', target }),
          choice({
            surface: 'luminous',
            accent: '#f8f5ef',
            effect: 'glow-soft',
          }),
          choice({ surface: 'quiet', ink: '#fdfdfd', muted: '#fdfdfd' }),
        ],
      }),
    ).presentation!;
    expect(p.choices.map((c) => c.surface)).toEqual([
      'outline',
      'outline',
      'outline',
    ]);
    expect(p.choices[0]!.target).toEqual(target);
    expect(p.choices[1]!.effect).toBe('none');
    for (const c of p.choices) {
      expect(contrastRatio(c.accent, p.options.surface)).toBeGreaterThanOrEqual(
        3,
      );
    }
  });

  it('keeps safe filled choice and verifies ink against the accent fill', () => {
    const p = resolvePlayerPaint(
      fixture({
        choices: [
          choice({
            surface: 'filled',
            accent: '#1a4f8a',
            ink: '#ffffff',
            muted: '#ffffff',
          }),
        ],
      }),
    ).presentation!;
    expect(p.choices[0]!.surface).toBe('filled');
    expect(
      contrastRatio(p.choices[0]!.ink, p.choices[0]!.accent),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('does not mutate input and returns independent copies', () => {
    const input = fixture({
      choices: [choice({ surface: 'filled', accent: '#f6f3ec' })],
    });
    const snapshot = structuredClone(input);
    const p = resolvePlayerPaint(input).presentation!;
    expect(input).toEqual(snapshot);
    expect(p).not.toBe(input);
    expect(p.choices[0]!).not.toBe(input.choices[0]);
    expect(p.choices[0]!.target).not.toBe(input.choices[0]!.target);
    p.choices[0]!.ink = '#123456';
    expect(input.choices[0]!.ink).toBe(snapshot.choices[0]!.ink);
  });

  it('scopes all new paint to --px-* variables', () => {
    const { style } = resolvePlayerPaint(fixture());
    expect(Object.keys(style).length).toBeGreaterThan(0);
    for (const k of Object.keys(style))
      expect(k.startsWith('--px-')).toBe(true);
  });

  it('invalid hex surface falls back to an opaque known plate', () => {
    const p = resolvePlayerPaint(
      fixture({ narrative: roles('url(x)', '#14202b') }),
    ).presentation!;
    expect(p.narrative.surface).toBe('#ffffff');
  });
});
