export type Lang = 'cs' | 'en';
export type ProjectSlug = 'restaurant' | 'automotive' | 'real-estate' | 'ai-voice';

// NOTE: Replace with the production domain before launch (or set SITE_URL at build time).
export const SITE_URL = (import.meta.env.SITE || 'https://kern.studio').replace(/\/+$/, '');

// The site can be served from a sub-path (e.g. GitHub Pages project sites at /kern-studio/).
// `BASE` is "" at the root and "/kern-studio" for the Pages demo.
const rawBase = import.meta.env.BASE_URL || '/';
export const BASE = rawBase === '/' ? '' : rawBase.replace(/\/+$/, '');

/** Prefixes a root-relative path with the configured base path. */
export function withBase(path: string): string {
  if (!path.startsWith('/')) return path;
  return BASE && !path.startsWith(`${BASE}/`) ? `${BASE}${path}` : path;
}

const localized = (cs: string, en: string): Record<Lang, string> => ({ cs: withBase(cs), en: withBase(en) });

export const routes = {
  home: localized('/', '/en/'),
  projects: localized('/projekty/', '/en/projects/'),
  privacy: localized('/ochrana-osobnich-udaju/', '/en/privacy/'),
  terms: localized('/obchodni-podminky/', '/en/terms/'),
  project(lang: Lang, slug: ProjectSlug): string {
    return withBase(lang === 'cs' ? `/projekty/${slug}/` : `/en/projects/${slug}/`);
  },
  concept(lang: Lang, slug: ProjectSlug): string {
    return withBase(lang === 'cs' ? `/koncepty/${slug}/` : `/en/concepts/${slug}/`);
  },
} as const;

export const projectSlugs: ProjectSlug[] = ['restaurant', 'automotive', 'real-estate', 'ai-voice'];

export function otherLang(lang: Lang): Lang {
  return lang === 'cs' ? 'en' : 'cs';
}

/** Absolute URL helper used for canonical / Open Graph / structured data. */
export function absoluteUrl(path: string): string {
  return new URL(path, `${SITE_URL}/`).href;
}

/** Builds a link to the home contact section with a preselected project type. */
export function contactHref(lang: Lang, project?: string): string {
  const base = routes.home[lang];
  const query = project ? `?project=${encodeURIComponent(project)}` : '';
  return `${base}${query}#contact`;
}

/** Builds a home anchor link that also works from inner pages. */
export function sectionHref(lang: Lang, section: string): string {
  return `${routes.home[lang]}#${section}`;
}
