// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

/**
 * `SITE_URL` and `BASE_PATH` are optional build-time overrides used for the
 * GitHub Pages demo (see .github/workflows/deploy.yml). Without them the site
 * builds for the production domain at the root path.
 */
const rawBase = process.env.BASE_PATH || '/';
const base = rawBase === '/' ? '/' : `/${rawBase.replace(/^\/+|\/+$/g, '')}`;
const site = (process.env.SITE_URL || 'https://kern.studio').replace(/\/+$/, '');

// NOTE: Replace `site` with the production domain before going live.
// It is used for canonical URLs, hreflang tags, Open Graph and the sitemap.
export default defineConfig({
  site,
  base,
  output: 'static',
  integrations: [sitemap({ filter: (page) => !/\/404\/?$/.test(page) })],
  build: {
    inlineStylesheets: 'auto',
  },
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'hover',
  },
  devToolbar: {
    enabled: false,
  },
});
