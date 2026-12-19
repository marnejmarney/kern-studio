// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

/**
 * `SITE_URL` and `BASE_PATH` are optional build-time overrides (useful for
 * sub-path previews). Without them the site builds for the production domain
 * https://mdkern.com at the root path.
 */
const rawBase = process.env.BASE_PATH || '/';
const base = rawBase === '/' ? '/' : `/${rawBase.replace(/^\/+|\/+$/g, '')}`;
const site = (process.env.SITE_URL || 'https://mdkern.com').replace(/\/+$/, '');

// Production site URL — used for canonical URLs, hreflang tags, Open Graph,
// JSON-LD and the sitemap. Override at build time with SITE_URL if needed.
export default defineConfig({
  site,
  base,
  output: 'static',
  // Terms & Conditions are kept out of the sitemap until they can be completed
  // (no trade licence / IČO yet); the pages are also marked noindex.
  integrations: [sitemap({ filter: (page) => !/\/404\/?$/.test(page) && !/\/(obchodni-podminky|en\/terms)\/?$/.test(page) })],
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
