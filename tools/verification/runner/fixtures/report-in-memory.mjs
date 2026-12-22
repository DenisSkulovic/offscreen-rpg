// Where a unit test's report goes: memory. report.integration.mjs writes a real one.
export const repoRoot = '/nowhere/repository';

export const written = [];

export const openReport = (root) => ({
  path: `${root}/.offscreen/verification/run-1/report.json`,
  write: (text) => void written.push(text),
});
