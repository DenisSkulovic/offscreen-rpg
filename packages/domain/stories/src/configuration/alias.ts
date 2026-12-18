export const ALIAS_MAX = 48;
const FALLBACK = 'reference';

/** Lowercase `[a-z0-9-]`, no leading/trailing/double hyphen, at most 48 characters. */
export function slugify(title: string): string {
  const slug = title
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, ALIAS_MAX)
    .replace(/-+$/g, '');
  return slug === '' ? FALLBACK : slug;
}

/**
 * Server-derived mount alias from the collection title. A collision within the
 * configuration (`taken`) gets `-2`, `-3`, ...; the base is shortened so the
 * suffixed alias still fits in 48 characters. Pure; does not mutate `taken`.
 */
export function deriveAlias(title: string, taken: ReadonlySet<string>): string {
  const base = slugify(title);
  if (!taken.has(base)) {
    return base;
  }
  for (let n = 2; ; n += 1) {
    const suffix = `-${String(n)}`;
    const candidate = `${base.slice(0, ALIAS_MAX - suffix.length).replace(/-+$/g, '')}${suffix}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }
}
