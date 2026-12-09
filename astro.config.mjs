// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://albruh.tech',
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory', inlineStylesheets: 'auto' },
  prefetch: { prefetchAll: false, defaultStrategy: 'hover' },
  integrations: [
    sitemap({
      // work case studies default to noindex; keep them and the 404 out of the sitemap
      filter: (page) => !/\/work\/\d\d\/$/.test(page) && !page.endsWith('/404/'),
    }),
  ],
  vite: {
    build: { sourcemap: false, assetsInlineLimit: 0 },
  },
});
