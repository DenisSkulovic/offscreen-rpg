import type { InspectionCoverage } from '@offscreen/story-play/schemas';

/** A missing fact is named, never shown as zero or empty. */
export function CoverageLabel({
  coverage,
}: Readonly<{ coverage: InspectionCoverage }>) {
  return <span className="rounded border px-1 text-sm">{coverage}</span>;
}
