import type { Preview } from '@storybook/react-vite';
import './workshop.css';

/** The root attribute the host sets for the participant's color scheme (DS-13). */
function applyScheme(scheme: unknown) {
  const root = document.documentElement;
  if (scheme === 'light' || scheme === 'dark') {
    root.dataset.theme = scheme;
  } else {
    delete root.dataset.theme;
  }
}

const preview: Preview = {
  globalTypes: {
    scheme: {
      description: 'Color scheme',
      toolbar: {
        title: 'Scheme',
        icon: 'mirror',
        items: ['system', 'light', 'dark'],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { scheme: 'system' },
  decorators: [
    (Story, { globals }) => {
      applyScheme(globals.scheme);
      return Story();
    },
  ],
  parameters: {
    controls: { expanded: true },
    layout: 'centered',
    a11y: {
      // DS-37: an axe violation fails the story test.
      test: 'error',
      options: {
        runOnly: {
          type: 'tag',
          values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
        },
      },
    },
  },
};

export default preview;
