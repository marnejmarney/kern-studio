# KERN® — WE BUILD WHAT'S NEXT.

Premium digital studio website (Czech + English) with a warm editorial visual language — a light
warm-grey canvas, deep charcoal cards, a champagne-gold accent and full-colour photography — built
as a static multi-page site with **Astro 7**, vanilla TypeScript and a small **Express** server for
the contact form.

> Everything in the portfolio (NOIR, VANTA, FORMA and KERN VOICE) is a **concept / demo**, clearly
> labelled as such. No client history, testimonials, awards or real contact details are invented.

---

## Quick start

```bash
npm install
npm run dev        # Astro dev server → http://localhost:4321
npm run build      # static output in dist/
npm start          # Express server (dist/ + POST /api/contact) → http://localhost:4321
```

> On Windows PowerShell with a blocked `npm.ps1`, use `npm.cmd run build` etc.

Other scripts:

| Script | Purpose |
| --- | --- |
| `npm run preview` | Astro's static preview of `dist/` (no contact endpoint) |
| `npm run check` | Astro + TypeScript diagnostics |
| `npm run shots` | Re-capture concept screenshots + OG image with headless Edge/Chromium |

---

## Routes

| Page | Czech | English |
| --- | --- | --- |
| Home (one-page: hero, services, work, business-systems dashboard, project mosaic, AI, why, process, about, contact) | `/` | `/en/` |
| Project case study (concept) | `/projekty/<slug>/` | `/en/projects/<slug>/` |
| Live concept site (standalone design) | `/koncepty/<slug>/` | `/en/concepts/<slug>/` |
| Privacy policy | `/ochrana-osobnich-udaju/` | `/en/privacy/` |
| Terms & conditions | `/obchodni-podminky/` | `/en/terms/` |
| 404 | `/404.html` (served for any unknown path) | `/en/404/` |

`<slug>` is one of `restaurant`, `automotive`, `real-estate`, `ai-voice`.

Every page has a `hreflang` alternate and the header language switcher maps the current page to its
counterpart in the other language.

---

## Project structure

```
public/
  config.js            Runtime configuration (contact endpoint, e-mail, social links)
  favicon.svg  og-image.jpg
  shots/               Desktop / mobile screenshots of the four concept sites
scripts/
  screenshots.mjs      Playwright-core capture of concept screenshots + OG image
server.mjs             Express: serves dist/ and handles POST /api/contact
src/
  assets/images/       Source photography (Unsplash, displayed in full colour)
  components/          Homepage sections (Hero, Services, Work, Systems, DiamondStrip, AiSection,
                       AiDemo, WhyKern, Process, About, Contact, …), ProjectDetail, LegalPage,
                       BaseHead, Header, Footer
  components/concepts/ Four self-contained concept sites (NOIR, VANTA, FORMA, KERN VOICE)
  data/                i18n.ts (all CS/EN copy), projects.ts (case studies), legal.ts, routes.ts
  layouts/             BaseLayout (main site), ConceptLayout (standalone concepts)
  pages/               Routes (see table above), plus robots.txt.ts and site.webmanifest.ts
  scripts/             main.ts, hero-canvas.ts, ai-demo.ts, contact.ts
  styles/              global.css (design system), concept.css (shared concept reset)
```

### Business systems section

The homepage includes a **Firemní systémy / Business systems** section (after Work) that presents
KERN's custom internal software capability: an illustrative dark dashboard preview ("KERN OS",
clearly labelled as sample data, not client data) and an 11-module grid — Overview, Service,
Attendance, Assets, AI assistant, Revit agent, Tasks & maintenance, Documents, Customers,
Employees and Company server. Its CTA prefills the contact form with the *Internal system /
dashboard* project type (`custom-system`).

### Design system

The main site uses a warm editorial palette: light warm-grey canvas `#D5D2CD`, near-black ink
`#0C0B0A`, deep charcoal surfaces `#0B0A09` / `#0D0C0B`, a champagne-gold accent `#C9A266`
(light `#E2C592`, deep `#8A6A36`) and full-colour photography. Sections pair oversized light
sentence-case headings with dark rounded cards, pill navigation, translucent glass forms and a
soft-glow hero. Display type is Inter Tight (variable), body text Manrope, labels JetBrains Mono.
The concept sites keep their own identity on top of the same warm palette — NOIR (dark + cream
serif), VANTA (dark + red accents), FORMA (light paper editorial) and KERN VOICE (charcoal + gold).
Cormorant Garamond (NOIR) and Newsreader (FORMA) are added there. Fonts are self-hosted through
Fontsource — no third-party font requests.

### Motion & accessibility

- Lenis smooth scrolling (disabled with `prefers-reduced-motion`), reveal / line-mask animations,
  magnetic buttons, tilt cards, custom cursor (fine pointers only), page fade transitions.
- The hero canvas and AI call waveforms pause when offscreen; all animation is reduced or removed
  under `prefers-reduced-motion: reduce`.
- Mobile navigation is a full-screen dialog with focus trap, `Escape` to close and `inert` background.
- Semantic landmarks, skip link, visible focus styles, labelled controls, `aria-live` form status.

---

## Configuration before launch

1. **Production domain** — edit `site` in `astro.config.mjs` (used for canonical URLs, `hreflang`,
   Open Graph, JSON-LD and `sitemap-index.xml`). The placeholder is `https://kern.studio`; the
   `SITE_URL` and `BASE_PATH` environment variables override it at build time (used by GitHub Pages).
2. **Runtime config** — edit `public/config.js` (no rebuild needed):
   - `contactEndpoint` — `"/api/contact"` for the bundled server, any HTTPS JSON endpoint, or `""`
     to disable sending.
   - `contactEmail`, `instagramUrl`, `linkedinUrl` — placeholders that must be replaced.
3. **Contact delivery** — copy `.env.example` to `.env` and fill in `CONTACT_TO`, `CONTACT_FROM`
   and the SMTP settings (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`).
4. **Legal pages** — `/ochrana-osobnich-udaju/`, `/en/privacy/`, `/obchodni-podminky/` and
   `/en/terms/` are clearly marked templates. Replace the `[…]` placeholders (controller identity,
   dates) and have them reviewed before publishing. Texts live in `src/data/legal.ts`.
5. **Concept screenshots** — `public/shots/*.webp` are committed; re-run `npm run shots` after
   changing a concept (`npm run build && npm run shots && npm run build`).

### Honest contact form

The form validates on the client (inline, localized messages, error summary, honeypot, 15 s timeout)
and posts JSON to `contactEndpoint`.

- The server validates every field again, limits requests per IP (`CONTACT_RATE_LIMIT`, default 5
  per 15 minutes) and sends the inquiry via SMTP with Nodemailer.
- **Success is only reported on HTTP 2xx `{ "ok": true }` after SMTP accepted the message.**
- Without SMTP configuration the endpoint answers `503 { ok: false, code: "not_configured" }`; the
  browser shows an honest error with a `mailto:` fallback. No fake success is ever displayed.
- The server's error messages are localized according to the inquiry's `lang` (`cs` / `en`).

```bash
npm run build
npm start            # http://localhost:4321 — dist/ + /api/contact
```

`server.mjs` can be deployed to any Node.js host; or set `contactEndpoint` to a serverless /
third-party form endpoint and deploy `dist/` as pure static files.

### GitHub Pages demo

Every push to `main` (or a manual **Actions → Deploy to GitHub Pages → Run workflow**) builds and
publishes the static site via `.github/workflows/deploy.yml`:

**https://marnejmarney.github.io/kern-studio/**

- The workflow builds with `SITE_URL=https://marnejmarney.github.io` and `BASE_PATH=/kern-studio`.
  Both are optional; without them `npm run build` targets `https://kern.studio` at the root, exactly
  as before. `routes.ts` prefixes internal routes and assets with the base, and `robots.txt` /
  `site.webmanifest` are generated as endpoints so they follow it too.
- GitHub Pages is static-only, so `server.mjs` and `/api/contact` are not available there.
  `public/config.js` detects a `*.github.io` hostname and leaves `contactEndpoint` empty: the form
  still validates and then honestly says delivery is not configured, offering a prefilled `mailto:`
  fallback. No message is sent and no success is faked.
- To launch on your own domain instead, point the host at `dist/` and either run `server.mjs` or set
  a real `contactEndpoint` in `public/config.js`.

---

## Concept sites & disclaimers

| Concept | Live page | What it is |
| --- | --- | --- |
| **NOIR** — fine dining restaurant | `/koncepty/restaurant/` | Menu with tabs, gallery lightbox, demo reservation form |
| **VANTA** — premium auto atelier | `/koncepty/automotive/` | Services, package pricing, gallery, demo booking enquiry |
| **FORMA** — private real estate | `/koncepty/real-estate/` | Light editorial design, search + type filters, `<dialog>` property detail with gallery, demo enquiry |
| **KERN VOICE** — AI telephone operator | `/koncepty/ai-voice/` | Interface concept with a prepared call simulation, waveform, transcript, scenarios and an explicit "what it is not" section |

- Concept names, people, prices, addresses, availability and contact details are **illustrative**.
- Concept forms never send or store anything. They show a clearly labelled preview of a confirmation.
- KERN VOICE is a **simulation** — no live AI model or telephone line is connected.
- The same four projects are presented on the homepage and each has a case study at
  `/projekty/<slug>/` (`/en/projects/<slug>/`) covering overview, design concept, key features,
  live link, desktop/mobile mockups and technology.

---

## Credits

See [`CREDITS.md`](./CREDITS.md) for fonts, photography and tooling licences.
