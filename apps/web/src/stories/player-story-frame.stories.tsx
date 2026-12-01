import { storySnapshotSchema } from '@offscreen/story-interface/stories';
import { projectStoredSceneAppearance } from '@offscreen/story-interface/scene-publication';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { resolveLivePresentation } from '@/src/features/play/model/live-presentation';
import { resolvePlayerPaint } from '@/src/features/play/ui/player-paint';
import { PlayerStoryFrame } from '@/src/features/play/ui/player-story-frame';
import {
  harborPresentation,
  harborScope,
  resolveFixture,
} from '@/src/features/play/presentation/fixtures';
import { fixtureIds, makeStorySnapshot } from '@/src/test/story-fixtures';

const journal = (active: boolean) => (
  <p>{active ? 'Saved passages appear here.' : 'Journal is closed.'}</p>
);

const base = {
  storyId: fixtureIds.storyId,
  passageId: fixtureIds.passageId,
  storyLabel: 'Ashfall Approach',
  passageTitle: 'The silt gate',
  paragraphs: ['The road narrows toward the silt gate.'],
  intentions: [
    { id: 'walk', label: 'Walk the gate road' },
    { id: 'wait', label: 'Wait and watch' },
  ],
  interactionId: fixtureIds.interactionId,
  renderJournal: journal,
};

const meta = {
  title: 'PX/PlayerStoryFrame',
  component: PlayerStoryFrame,
  parameters: { layout: 'fullscreen', msw: { handlers: [] } },
} satisfies Meta<typeof PlayerStoryFrame>;

export default meta;
type Story = StoryObj<typeof meta>;

/** No stored directive: neutral paint. */
export const NoDirection: Story = {
  args: { ...base, paint: resolvePlayerPaint(null) },
};

/** Published subset: a real resolved fixture with only some fields painted. */
export const PublishedSubset: Story = {
  args: {
    ...base,
    interactionId: 'interaction-harbor',
    paint: resolvePlayerPaint(resolveFixture(harborPresentation, harborScope)),
  },
};

/** Rich V1: a stored directive projected through the actual scene-publication path. */
const richDirective = {
  schemaVersion: 1,
  scene: {
    palette: {
      backdrop: '#1a3040',
      accent: '#d7a15a',
      surfaceTint: '#1c2830',
    },
    atmosphere: { lighting: 'dim', vignette: 0.2 },
  },
  choices: [
    {
      target: {
        kind: 'legacy',
        interactionId: fixtureIds.interactionId,
        optionId: 'walk',
      },
      surface: 'filled',
      accent: '#d7a15a',
    },
  ],
};

const richSnapshot = (() => {
  const snapshot = makeStorySnapshot();
  const appearance = projectStoredSceneAppearance(
    {
      source: {
        storyId: fixtureIds.storyId,
        passageId: fixtureIds.passageId,
        interactionId: fixtureIds.interactionId,
      },
      directive: richDirective,
    },
    { storyId: snapshot.id, passageId: snapshot.current.id },
  );
  return storySnapshotSchema.parse({
    ...snapshot,
    current: { ...snapshot.current, ...(appearance ? { appearance } : {}) },
  });
})();

export const RichV1: Story = {
  args: {
    ...base,
    paint: resolvePlayerPaint(resolveLivePresentation(richSnapshot)),
  },
};

export const LongReader: Story = {
  args: {
    ...base,
    storyLabel: 'Невыговоримое-имя',
    passageTitle:
      'The silt gate at the far end of the long marsh road that nobody remembers building',
    paint: resolvePlayerPaint(null),
    // 10 paragraphs of 6000 characters each, with six choices.
    paragraphs: Array.from({ length: 10 }, (_, index) =>
      `Paragraph ${index + 1}. The wind from the channel pushes salt into the open door and lifts unfinished notes on the workbench, while the marsh path keeps its silence. `
        .repeat(40)
        .slice(0, 6000),
    ),
    intentions: [
      { id: 'walk', label: 'Walk the gate road' },
      { id: 'wait', label: 'Wait and watch' },
      { id: 'call', label: 'Call across the water' },
      { id: 'read', label: 'Read the unfinished notes on the workbench' },
      { id: 'close', label: 'Close the door against the salt wind' },
      { id: 'turn', label: 'Turn back toward the lamps' },
    ],
  },
};

/**
 * Dynamic fixture on the actual PlayerStoryFrame: the controls below the frame
 * (outside it) drive a same-id refresh and a new-passage arrival.
 */
function ArrivalDynamicHarness() {
  const [passageId, setPassageId] = useState<string>(fixtureIds.passageId);
  const [refreshes, setRefreshes] = useState(0);
  const [arrivals, setArrivals] = useState(0);
  return (
    <>
      <PlayerStoryFrame
        {...base}
        passageId={passageId}
        passageTitle={arrivals === 0 ? base.passageTitle : 'The far side'}
        paragraphs={[
          arrivals === 0
            ? 'The road narrows toward the silt gate.'
            : 'A lamp answers from the far side of the water.',
        ]}
        // New array identity on every refresh, same ids: a refetch, not an arrival.
        intentions={base.intentions.map((item) => ({ ...item }))}
        paint={resolvePlayerPaint(null)}
      />
      <div id="px-dynamic-controls">
        <button
          type="button"
          id="px-refresh-same"
          onClick={() => setRefreshes((n) => n + 1)}
        >
          Refresh same passage
        </button>
        <button
          type="button"
          id="px-deliver-new"
          onClick={() => {
            setArrivals((n) => n + 1);
            setPassageId('00000000-0000-4000-8000-0000000000a2');
          }}
        >
          Deliver new passage
        </button>
        <output id="px-dynamic-state">{`${refreshes}:${arrivals}`}</output>
      </div>
    </>
  );
}

export const ArrivalDynamic: Story = {
  args: { ...base, paint: resolvePlayerPaint(null) },
  render: () => <ArrivalDynamicHarness />,
};
