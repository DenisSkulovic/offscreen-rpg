export const catalogueEntry = (key: string) => ({
  key,
  title: `Title ${key}`,
  summary: `Summary ${key}`,
  file: `${key}.md`,
});

export const catalogueOf = (...entries: readonly object[]) => ({
  format: 'offscreen.starter-templates.v1',
  templates: entries,
});
