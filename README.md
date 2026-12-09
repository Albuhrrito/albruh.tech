# albruh.tech

Personal site of Albert Youssef. Astro 7, a single persistent WebGL2 canvas that renders at dither-cell resolution, GSAP and Lenis.

```sh
npm install
npm run dev        # http://localhost:4321
npm run build      # astro check + build + policy check over dist/
```

- `src/gl/`: the stage (persistent canvas), the portrait relief shader and the procedural specimens.
- `src/content/`: work entries, projects and experience as strict content collections.
- `scripts/bust/`: offline portrait pipeline (matte, depth, textures, posters). Inputs live outside the repo.
- `tools/`: capture ingest, poster rendering, the committed policy check and the local-only gate.

Hooks: `git config core.hooksPath .githooks` (the gate needs a private term list outside the repo).
