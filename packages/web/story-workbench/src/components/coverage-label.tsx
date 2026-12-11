import { Badge } from '@offscreen/design-system';
import type { InspectionCoverage } from '@offscreen/story-play/schemas';

/** A missing fact is named, never shown as zero or empty. */
export function CoverageLabel({
  coverage,
}: Readonly<{ coverage: InspectionCoverage }>) {
  return <Badge variant="outline">{coverage}</Badge>;
}
