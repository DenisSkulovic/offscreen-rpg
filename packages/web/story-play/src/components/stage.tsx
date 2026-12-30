import { Page } from '@offscreen/design-system';
import type { Passage } from '@offscreen/story-play/schemas';
import { type CSSProperties, type ReactNode, useState } from 'react';

type Scene = Passage['scene'];

export interface Look {
  /** The scene of the passage on the screen; none is neutral. */
  scene: Scene;
  /** The reader has come to that passage, so the surroundings may change to it (SPW-106). */
  reached: boolean;
}

/**
 * The page of a story in its surroundings. Everything on the page stands on an opaque sheet, so
 * that nothing of a scene is ever behind a word or a control (SPW-105).
 */
export function Stage({
  look,
  children,
}: {
  look: Look | undefined;
  children: ReactNode;
}) {
  return (
    <div className="relative isolate has-[>[data-scenery]]:min-h-svh">
      {look && <Surroundings {...look} />}
      <Page width="prose" className="relative">
        <div className="-mx-2 space-y-6 rounded-xl bg-background p-2 sm:-mx-6 sm:p-6">
          {children}
        </div>
      </Page>
    </div>
  );
}

/**
 * The look the screen opened with, and each later one fading in over the one before (SPW-108).
 * It follows the window while the page is read.
 */
function Surroundings({ scene, reached }: Look) {
  const key = JSON.stringify(scene ?? null);
  const [looks, setLooks] = useState([{ key, scene }]);
  const latest = looks.at(-1);
  if (reached && latest && latest.key !== key) {
    setLooks([latest, { key, scene }]);
  }
  if (looks.length === 1 && !looks[0]?.scene) {
    return null;
  }
  return (
    <div
      aria-hidden="true"
      data-scenery
      data-testid="surroundings"
      className="pointer-events-none absolute inset-0 overflow-clip print:hidden forced-colors:hidden"
    >
      <div className="sticky top-0 h-lvh">
        {looks.map((look, index) => (
          <SceneLayers
            key={look.key}
            scene={look.scene}
            fade={
              index > 0
                ? 'duration-400 motion-safe:animate-in motion-safe:fade-in'
                : ''
            }
          />
        ))}
      </div>
    </div>
  );
}

const FALL = 'absolute bg-radial from-ambience-light to-transparent to-70%';
const AROUND = 'absolute inset-0 bg-radial from-transparent to-ambience-light';

/** Where the light falls from each direction: soft, then focused. */
const LIGHTS = {
  above: [
    `${FALL} inset-x-0 -top-1/2 h-full`,
    `${FALL} inset-x-0 -top-1/4 h-1/2`,
  ],
  below: [
    `${FALL} inset-x-0 -bottom-1/2 h-full`,
    `${FALL} inset-x-0 -bottom-1/4 h-1/2`,
  ],
  left: [
    `${FALL} inset-y-0 -left-1/2 w-full`,
    `${FALL} inset-y-1/6 -left-1/4 w-1/2`,
  ],
  right: [
    `${FALL} inset-y-0 -right-1/2 w-full`,
    `${FALL} inset-y-1/6 -right-1/4 w-1/2`,
  ],
  around: [`${AROUND} from-20%`, `${AROUND} from-60%`],
};

/** One scene, from the bottom up: its two colors, the light, the veil and the pattern (SPW-104). */
function SceneLayers({ scene, fade }: { scene: Scene; fade: string }) {
  if (!scene) {
    return (
      <div
        data-testid="look"
        className={`absolute inset-0 bg-background ${fade}`}
      />
    );
  }
  const { base, second, light, direction, spread, haze, texture } = scene;
  const colors: CSSProperties & Record<`--ambience-${string}`, string> = {
    '--ambience-base': base,
    '--ambience-second': second,
    '--ambience-light': light,
    '--ambience-veil': `color-mix(in srgb, white 70%, ${second})`,
  };
  return (
    <div
      data-testid="look"
      className={`absolute inset-0 overflow-clip bg-linear-to-b from-ambience-base to-ambience-second ${fade}`}
      style={colors}
    >
      <div className={LIGHTS[direction][spread === 'soft' ? 0 : 1]} />
      {haze !== 'none' && (
        <div
          className={`absolute inset-0 bg-ambience-veil ${haze === 'faint' ? 'opacity-25' : 'opacity-60'}`}
        />
      )}
      {texture !== 'smooth' && (
        <div
          data-texture={texture}
          className="absolute inset-0 bg-ambience-pattern"
        />
      )}
    </div>
  );
}
