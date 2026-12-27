# 迷獸室內樂團 · MISOL Chamber Orchestra

Official website of **MISOL Chamber Orchestra (迷獸室內樂團)** — founded June 28, 2016 by Navisk Skywoofer (天狼納維斯).

Marking 10 continuous years (2016–2026) with a permanent organizational structure and **70 resident members**, performing both inside and outside the furry fandom.

## Features

- **Seven-Realm Opening Stage**: GLSL sky shader, 3D bronze armillary sphere (Three.js), and 7-realm weather particles.
- **Interactive Verovio 6.5.0 Score Player**: Two engraved movements (*I. 初光 / First Light*, *II. 初融 / First Thaw*) with notehead-anchored playhead tracking, transposition (`-2 / 0 / +2`), bowing vs. pizzicato/staccato toggle, SVG export, and real-time oscilloscope.
- **Self-Hosted VSCO 2 CE Audio Engine**: 56 dual-layer (`p` / `f`) Opus & M4A samples sharing a single native `AudioContext` between Tone.js and `smplr`, routed through a Dattorro reverb AudioWorklet.
- **6 Languages**: `繁體中文`, `简体中文`, `日本語`, `한국어`, `English`, `Français`.
- **Interactive Editorial Sections**: Horizontal diamond 10-year chronicle, 3D flip-card performance archive, architectural 3D seating stage, project showcase, crisp 3D resonance constellation & lazy-loaded 3D globe, local contact draft salon, and snow-covered 7-ring ruin epilogue.
- **AIO / Structured Discovery**: `llms.txt`, `llms-full.txt`, `robots.txt`, `sitemap.xml`, Schema.org JSON-LD (`MusicGroup`, `FAQPage`, `WebSite`), and visible `#dossier` FAQ.

## Local Development

```bash
npm install
npm run dev
```

Build production bundle:

```bash
npm run build
npm run preview
```

## Deployment (GitHub Pages)

This repository uses `base: './'` in `vite.config.js` so all asset, Service Worker, PWA, and AIO paths remain relative — ready for both GitHub Pages subpath hosting and attaching a custom domain later without hardcoding URLs.

Pushes to `main` automatically build and deploy `dist/` via `.github/workflows/deploy-pages.yml`.

## Custom Domain Note

When a custom domain is ready later:
1. Configure it in **Settings → Pages → Custom domain** (which creates a `CNAME` record).
2. Optionally update `sitemap.xml`, `robots.txt`, `og:image`, and JSON-LD `url` to the canonical domain.
3. For custom HTTP security headers (`public/_headers`, including CSP/HSTS/UTF-8 headers for `llms.txt`), deploy behind Cloudflare Pages or Netlify using the same repository.
