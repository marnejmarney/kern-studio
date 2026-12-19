export type Lang = 'cs' | 'en';
export type ProjectSlug = 'restaurant' | 'automotive' | 'real-estate' | 'ai-voice';

// NOTE: Replace with the production domain before launch.
export const SITE_URL = 'https://kern.studio';

const localized = (cs: string, en: string): Record<Lang, string> => ({ cs, en });

export const routes = {
  home: localized('/', '/en/'),
  projects: localized('/projekty/', '/en/projects/'),
  privacy: localized('/ochrana-osobnich-udaju/', '/en/privacy/'),
  terms: localized('/obchodni-podminky/', '/en/terms/'),
  project(lang: Lang, slug: ProjectSlug): string {
    return lang === 'cs' ? `/projekty/${slug}/` : `/en/projects/${slug}/`;
  },
  concept(lang: Lang, slug: ProjectSlug): string {
    return lang === 'cs' ? `/koncepty/${slug}/` : `/en/concepts/${slug}/`;
  },
} as const;

export const projectSlugs: ProjectSlug[] = ['restaurant', 'automotive', 'real-estate', 'ai-voice'];

export function otherLang(lang: Lang): Lang {
  return lang === 'cs' ? 'en' : 'cs';
}

/** Absolute URL helper used for canonical / Open Graph / structured data. */
export function absoluteUrl(path: string): string {
  return new URL(path, SITE_URL).href;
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
