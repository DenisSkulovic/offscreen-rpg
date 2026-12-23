import { describe, expect, it } from 'vitest';
import * as api from '@offscreen/document-viewer';

describe('public surface', () => {
  it('DV-15 the root exports exactly DocumentViewer', () => {
    expect(Object.keys(api)).toEqual(['DocumentViewer']);
    expect(typeof api.DocumentViewer).toBe('function');
  });
});
