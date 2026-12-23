# MD KERN® — WE BUILD WHAT'S NEXT.

Premium digital studio website (Czech + English) with a warm editorial visual language — a light
warm-grey canvas, deep charcoal cards, a champagne-gold accent and full-colour photography — built
as a static multi-page site with **Astro 7**, vanilla TypeScript and a small **Express** server for
the contact form.

> Everything in the portfolio (NOIR, VANTA, FORMA and MD KERN VOICE) is a **concept / demo**, clearly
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
  config.js            Runtime configuration (Web3Forms key, contact endpoint, e-mail, phone)
  CNAME                GitHub Pages custom domain (mdkern.com)
  brand/               MD KERN logo (mdkern-logo.webp/.png, white on transparent)
  favicon-32.png  apple-touch-icon.png  icon-192.png  icon-512.png   "MD" app icons
  og-image.jpg         Social sharing preview (homepage hero, 1200 × 630)
  shots/               Desktop / mobile screenshots of the four concept sites
scripts/
  screenshots.mjs      Playwright-core capture of concept screenshots + OG image
  3d-lab/              Workshop for the 3D scenes: test page, screenshots, speed checks (own README)
  models/              Blender scripts that build the 3D models, and the optimiser for the web
server.mjs             Express: serves dist/ and handles POST /api/contact
src/
  assets/images/       Source photography (Unsplash, displayed in full colour)
  assets/models/       3D models (compressed .glb), made by the scripts in scripts/models
  assets/posters/      Stills rendered from the 3D scenes
  components/          Homepage sections (Hero, Services, Work, Systems, DiamondStrip, AiSection,
                       AiDemo, WhyKern, Process, About, Contact, …), ProjectDetail, LegalPage,
                       BaseHead, Header, Footer
  components/concepts/ Four self-contained concept sites (NOIR, VANTA, FORMA, MD KERN VOICE)
  data/                i18n.ts (all CS/EN copy), projects.ts (case studies), legal.ts, routes.ts
  layouts/             BaseLayout (main site), ConceptLayout (standalone concepts)
  pages/               Routes (see table above), plus robots.txt.ts and site.webmanifest.ts
  scripts/             main.ts, hero-glass.ts, ai-demo.ts, contact.ts
  three/               The 3D scenes (one folder per concept) and what they share (core/)
  styles/              global.css (design system), concept.css (shared concept reset)
```

### Business systems section

The homepage includes a **Firemní systémy / Business systems** section (after Work) that presents
MD KERN's custom internal software capability: an illustrative dark dashboard preview ("MD KERN OS",
clearly labelled as sample data, not client data) and an 11-module grid — Overview, Service,
Attendance, Assets, AI assistant, Revit agent, Tasks & maintenance, Documents, Customers,
Employees and Company server. Its CTA prefills the contact form with the *Internal system /
dashboard* project type (`custom-system`).

### 3D scenes

NOIR, VANTA, FORMA and MD KERN VOICE each have a real-time 3D scene (three.js / WebGL) on their
concept page, and the same scenes run in the four portfolio cards on the homepage. All models are
our own, built by scripts in Blender. The order on every page is: a still rendered from the scene
shows at once, the 3D code is fetched after the page has loaded and only near the screen, then the
live picture fades in over the still. Each device gets one of three quality levels, the resolution
follows its speed, and devices without WebGL, with data saver or with a very slow graphics chip
keep the still. `?stage=off|low|medium|high` in the address forces a level for testing. How to change
a scene or a model is described in [`scripts/3d-lab/README.md`](./scripts/3d-lab/README.md).

### Design system

The main site uses a warm editorial palette: light warm-grey canvas `#D5D2CD`, near-black ink
`#0C0B0A`, deep charcoal surfaces `#0B0A09` / `#0D0C0B`, a champagne-gold accent `#C9A266`
(light `#E2C592`, deep `#8A6A36`) and full-colour photography. Sections pair oversized light
sentence-case headings with dark rounded cards, pill navigation, translucent glass forms and a
soft-glow hero. Display type is Inter Tight (variable), body text Manrope, labels JetBrains Mono.
The concept sites keep their own identity on top of the same warm palette — NOIR (dark + cream
serif), VANTA (dark + red accents), FORMA (light paper editorial) and MD KERN VOICE (charcoal + gold).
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

1. **Production domain** — `site` in `astro.config.mjs` is `https://mdkern.com` (used for canonical
   URLs, `hreflang`, Open Graph, JSON-LD and `sitemap-index.xml`). `SITE_URL` and `BASE_PATH` are
   optional build-time overrides (e.g. for a sub-path preview).
2. **Runtime config** — edit `public/config.js` (no rebuild needed):
   - `contactEndpoint` — `"/api/contact"` for the bundled server, any HTTPS JSON endpoint, or `""`
     to disable sending. On static GitHub Pages hosts (`*.github.io` and `mdkern.com`) it is
     automatically treated as empty so the form stays honest.
   - `contactEmail` (`contact@mdkern.com`) and `contactPhone` (`+420 721 333 175`) — the published
     contact details, rendered in the contact section, footer and mobile menu.
   - `instagramUrl`, `linkedinUrl` — still generic platform URLs and should be replaced with the
     studio's real profile URLs.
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

### GitHub Pages deployment — mdkern.com

Every push to `main` (or a manual **Actions → Deploy to GitHub Pages → Run workflow**) builds and
publishes the static site via `.github/workflows/deploy.yml` to GitHub Pages, served on the custom
domain **https://mdkern.com** (Czech `/`, English `/en/`).

- `public/CNAME` contains `mdkern.com`; the GitHub Pages custom domain is
  `mdkern.com` (Settings → Pages → Custom domain) and HTTPS is enforced once the certificate is
  issued.
- The workflow builds with `SITE_URL=https://mdkern.com` at the root path. `BASE_PATH` remains
  available as an optional build-time override for sub-path previews; `routes.ts` prefixes internal
  routes and assets with it, and `robots.txt` / `site.webmanifest` are generated as endpoints so
  they follow it too.
- **DNS** for `mdkern.com` must point at GitHub Pages (replace any registrar parking / Squarespace
  records):

  | Type | Host | Value |
  | --- | --- | --- |
  | `A` | `@` | `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153` |
  | `AAAA` (optional) | `@` | `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153` |
  | `CNAME` | `www` | `marnejmarney.github.io` |

  Remove conflicting `A`/`AAAA`/`CNAME` records for `@` and `www` (e.g. Squarespace's
  `198.185.159.*` / `198.49.23.*` and `ext-sq.squarespace.com`). The old project URL
  `https://marnejmarney.github.io/kern-studio/` then redirects to `https://mdkern.com/`.
- GitHub Pages is static-only, so `server.mjs` and `/api/contact` are not available there.
  `public/config.js` detects both `*.github.io` and `mdkern.com` hostnames and leaves
  `contactEndpoint` empty: the form still validates and then honestly says delivery is not
  configured, offering a prefilled `mailto:` fallback to `contact@mdkern.com`. No success is faked.
- To handle real form delivery, either set a working `contactEndpoint` (e.g. a form service) or
  host `dist/` together with `server.mjs` on a Node.js host and adjust the hostname check in
  `public/config.js`.

---

## Concept sites & disclaimers

| Concept | Live page | What it is |
| --- | --- | --- |
| **NOIR** — fine dining restaurant | `/koncepty/restaurant/` | Menu with tabs, gallery lightbox, demo reservation form |
| **VANTA** — premium auto atelier | `/koncepty/automotive/` | Services, package pricing, gallery, demo booking enquiry |
| **FORMA** — private real estate | `/koncepty/real-estate/` | Light editorial design, search + type filters, `<dialog>` property detail with gallery, demo enquiry |
| **MD KERN VOICE** — AI telephone operator | `/koncepty/ai-voice/` | Interface concept with a prepared call simulation, waveform, transcript, scenarios and an explicit "what it is not" section |

- Concept names, people, prices, addresses, availability and contact details are **illustrative**.
- Concept forms never send or store anything. They show a clearly labelled preview of a confirmation.
- MD KERN VOICE is a **simulation** — no live AI model or telephone line is connected.
- The same four projects are presented on the homepage and each has a case study at
  `/projekty/<slug>/` (`/en/projects/<slug>/`) covering overview, design concept, key features,
  live link, desktop/mobile mockups and technology.

---

## Credits

See [`CREDITS.md`](./CREDITS.md) for fonts, photography and tooling licences.
