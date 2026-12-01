import type { CSSProperties } from 'react';
import { contrastRatio, isHexColor } from '../presentation/contrast';
import type {
  ResolvedChoice,
  ResolvedPresentation,
  SurfaceRoles,
} from '../presentation/types';

/** Normal text minimum (WCAG AA). */
const TEXT = 4.5;
/** Focus indicator and other non-text minimum. */
const NON_TEXT = 3;

const NEUTRAL_PLATE = '#ffffff';

export type PlayerPaint = {
  presentation: ResolvedPresentation | null;
  style: CSSProperties;
  surfaceMode: 'open' | 'plate';
};

function ok(fg: string, bg: string, min: number) {
  return isHexColor(fg) && isHexColor(bg) && contrastRatio(fg, bg) >= min;
}

function solid(color: string, fallback: string) {
  return isHexColor(color) ? color : fallback;
}

/** Pure black or white, whichever measures higher against every surface (tie black). */
function extremeFor(surfaces: readonly string[]) {
  const worst = (ink: string) =>
    Math.min(...surfaces.map((surface) => contrastRatio(ink, surface)));
  return worst('#ffffff') > worst('#000000') ? '#ffffff' : '#000000';
}

/** Keep the colour if it clears min on all surfaces; else pure black/white. */
function safeOn(color: string, surfaces: readonly string[], min: number) {
  return surfaces.every((surface) => ok(color, surface, min))
    ? color
    : extremeFor(surfaces);
}

function safeRoles(roles: SurfaceRoles): SurfaceRoles {
  const surface = solid(roles.surface, NEUTRAL_PLATE);
  const s = [surface];
  return {
    surface,
    ink: safeOn(roles.ink, s, TEXT),
    muted: safeOn(roles.muted, s, TEXT),
    quiet: safeOn(roles.quiet, s, TEXT),
  };
}

function safeChoice(
  choice: ResolvedChoice,
  readerSurface: string,
  optionSurface: string,
): ResolvedChoice {
  const copy: ResolvedChoice = {
    ...choice,
    target: structuredClone(choice.target),
  };
  const accent = isHexColor(choice.accent) ? choice.accent : '';
  const accentOk = (surface: string) =>
    accent !== '' && ok(accent, surface, NON_TEXT);
  const inkOn = (surface: string) =>
    ok(choice.ink, surface, TEXT) && ok(choice.muted, surface, TEXT);

  let surface = choice.surface;
  if (surface === 'filled') {
    // Fill is the actual accent; ink must read on it and the fill must read on the options plate.
    if (!(accent && inkOn(accent) && accentOk(optionSurface)))
      surface = 'outline';
  } else if (surface === 'quiet') {
    if (!inkOn(readerSurface)) surface = 'outline';
  } else if (!(inkOn(optionSurface) && accentOk(optionSurface))) {
    // outline and luminous are painted on the options plate.
    surface = 'outline';
  }
  if (surface !== choice.surface && choice.surface === 'luminous')
    copy.effect = 'none';
  if (surface !== choice.surface) copy.effect = 'none';
  copy.surface = surface;

  if (surface === 'filled') {
    copy.accent = accent;
    copy.ink = safeOn(choice.ink, [accent], TEXT);
    copy.muted = safeOn(choice.muted, [accent], TEXT);
  } else {
    const plate = surface === 'quiet' ? readerSurface : optionSurface;
    copy.ink = safeOn(choice.ink, [plate], TEXT);
    copy.muted = safeOn(choice.muted, [plate], TEXT);
    copy.accent = safeOn(choice.accent, [plate], NON_TEXT);
  }
  if (!isHexColor(copy.accent)) copy.accent = extremeFor([optionSurface]);
  return copy;
}

/**
 * Resolve once in the parent; feed the same copy to legacy and campaign matchers.
 * Input is never mutated. Only paint changes; identity and choice targets are preserved.
 */
export function resolvePlayerPaint(
  presentation: ResolvedPresentation | null,
): PlayerPaint {
  if (!presentation) {
    return { presentation: null, style: {}, surfaceMode: 'plate' };
  }

  const narrative = safeRoles(presentation.narrative);
  const chrome = safeRoles(presentation.chrome);
  const optionRoles = safeRoles(presentation.options);
  const options = {
    ...optionRoles,
    edge: safeOn(presentation.options.edge, [optionRoles.surface], NON_TEXT),
  };

  const backdrop = presentation.backdrop;
  const backdropColor =
    backdrop.kind === 'solid' && isHexColor(backdrop.color)
      ? backdrop.color
      : null;
  const interfering =
    presentation.media.some((m) => m.slot.kind === 'backdrop') ||
    presentation.texture !== 'none' ||
    presentation.textureIntensity > 0 ||
    presentation.lighting !== 'neutral' ||
    presentation.vignette > 0;

  // Open only on a verifiably solid, undisturbed backdrop where every boundary passes.
  const open =
    backdropColor !== null &&
    !interfering &&
    presentation.stage === 'open' &&
    [presentation.ink, presentation.muted, presentation.quiet].every((c) =>
      ok(c, backdropColor, TEXT),
    ) &&
    ok(presentation.accent, backdropColor, NON_TEXT) &&
    ok(presentation.focus, backdropColor, NON_TEXT) &&
    ok(presentation.status, backdropColor, TEXT);

  const surfaceMode: 'open' | 'plate' = open ? 'open' : 'plate';
  const readerSurface = open ? backdropColor : narrative.surface;

  // Focus must be visible on every surface it can land on.
  const focusSurfaces = [
    narrative.surface,
    chrome.surface,
    options.surface,
    ...(backdropColor ? [backdropColor] : []),
  ];
  const focus = safeOn(presentation.focus, focusSurfaces, NON_TEXT);
  // Chrome may be light while the reader plates are dark; no single colour can
  // clear both, so each region's ring is checked against its own surfaces. When
  // one colour clears every surface the two regions resolve identically.
  const readerFocus = safeOn(
    presentation.focus,
    [
      narrative.surface,
      options.surface,
      ...(open && backdropColor ? [backdropColor] : []),
    ],
    NON_TEXT,
  );
  const chromeFocus = safeOn(presentation.focus, [chrome.surface], NON_TEXT);
  const status = safeOn(
    presentation.status,
    [chrome.surface, readerSurface],
    TEXT,
  );
  const ink = safeOn(presentation.ink, [readerSurface], TEXT);
  const muted = safeOn(presentation.muted, [readerSurface], TEXT);
  const quiet = safeOn(presentation.quiet, [readerSurface], TEXT);
  const accent = safeOn(presentation.accent, [readerSurface], NON_TEXT);
  const actionInk = safeOn(presentation.actionInk, [accent], TEXT);

  const painted: ResolvedPresentation = {
    ...presentation,
    // Identity fields are carried by the spread; choices are re-copied below.
    backdrop: structuredClone(presentation.backdrop),
    narrative,
    chrome,
    options,
    surface: narrative.surface,
    ink,
    muted,
    quiet,
    accent,
    actionInk,
    focus,
    status,
    stage: open
      ? 'open'
      : presentation.stage === 'open'
        ? 'quiet-surface'
        : presentation.stage,
    // Decoration that interferes with reading is disabled in plate mode.
    ...(open
      ? {}
      : {
          media: presentation.media
            .filter((m) => m.slot.kind !== 'backdrop')
            .map((m) => structuredClone(m)),
          lighting: 'neutral' as const,
          vignette: 0,
          texture: 'none' as const,
          textureIntensity: 0,
        }),
    choices: presentation.choices.map((c) =>
      safeChoice(c, readerSurface, options.surface),
    ),
    rejected: presentation.rejected.map((r) => ({ ...r })),
  };
  if (open) painted.media = presentation.media.map((m) => structuredClone(m));

  const style = {
    '--px-reader-bg': readerSurface,
    '--px-reader-ink': ink,
    '--px-reader-muted': muted,
    '--px-reader-quiet': quiet,
    '--px-accent': accent,
    '--px-action-ink': actionInk,
    '--px-focus': readerFocus,
    '--px-chrome-focus': chromeFocus,
    '--px-status': status,
    '--px-chrome-bg': chrome.surface,
    '--px-chrome-ink': chrome.ink,
    '--px-chrome-muted': chrome.muted,
    '--px-option-bg': options.surface,
    '--px-option-ink': options.ink,
    '--px-option-muted': options.muted,
    '--px-option-edge': options.edge,
  } as CSSProperties;

  return { presentation: painted, style, surfaceMode };
}
