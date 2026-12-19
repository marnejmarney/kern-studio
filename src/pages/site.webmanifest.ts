import type { APIRoute } from 'astro';
import { withBase } from '@/data/routes';

export const GET: APIRoute = () => {
  const manifest = {
    name: 'MD KERN® — Digital Studio',
    short_name: 'MD KERN®',
    description: 'We build what’s next. Premium web design, development and AI automation.',
    start_url: withBase('/'),
    scope: withBase('/'),
    display: 'standalone',
    background_color: '#d5d2cd',
    theme_color: '#d5d2cd',
    lang: 'cs',
    icons: [
      {
        src: withBase('/favicon.svg'),
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any',
      },
    ],
  };

  return new Response(`${JSON.stringify(manifest, null, 2)}\n`, {
    headers: { 'Content-Type': 'application/manifest+json; charset=utf-8' },
  });
};
