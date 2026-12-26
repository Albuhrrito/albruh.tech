# albruh.tech

Personal site of Albert Youssef. Astro 7, a single persistent WebGL2 canvas that renders at dither-cell resolution, GSAP and Lenis.

```sh
npm install
npm run dev        # http://localhost:4321
npm run build      # astro check + build + policy check over dist/
```

- `src/gl/`: the stage (one persistent canvas behind the page), the portrait relief, the relief Earth (`earth.ts`: a pose per section, picked with `data-earth`) and the procedural specimens.
- Palettes: three blocks of variables at the top of `src/styles/global.css`. The 3D reads the same variables.
- `src/content/`: work entries, projects and experience as strict content collections.
- `scripts/earth/`: offline Earth and Moon textures from NASA rasters.
- `scripts/bust/`: offline portrait pipeline (matte, depth, textures, posters). Inputs live outside the repo.
- `tools/`: capture ingest, poster rendering, the committed policy check and the local-only gate.

Hooks: `git config core.hooksPath .githooks` (the gate needs a private term list outside the repo).
