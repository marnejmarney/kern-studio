// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// NOTE: Replace `site` with the production domain before going live.
// It is used for canonical URLs, hreflang tags, Open Graph and the sitemap.
export default defineConfig({
  site: 'https://kern.studio',
  output: 'static',
  integrations: [sitemap()],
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
