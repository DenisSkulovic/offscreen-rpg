/** One histogram point as the process would export it. */
export interface Measurement {
  readonly name: string;
  readonly unit: string;
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly count: number;
  readonly sum: number | undefined;
  readonly boundaries: readonly number[];
}

/** Makes a fresh meter provider the process's own; the answer reads the histogram points it would export (OBS-75). */
export function measurements(): () => Promise<Measurement[]> {
  throw new Error('not built');
}
