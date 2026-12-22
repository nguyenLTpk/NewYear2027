import { defineConfig, type Plugin } from 'vite';

/**
 * Social crawlers (Facebook, Zalo, Messenger) need absolute og:image URLs. The page itself stays
 * path-independent (`base: './'`); set SITE_URL at build time to rewrite the share-preview meta tags,
 * e.g. `SITE_URL=https://example.com/tet2027 npm run build`. Without it the relative URL is kept.
 */
function absoluteSocialMeta(): Plugin {
  const site = (process.env.SITE_URL ?? '').replace(/\/+$/, '');
  return {
    name: 'absolute-social-meta',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (!site) return html;
        return html
          .replace(/content="\.\/og-image\.png"/g, `content="${site}/og-image.png"`)
          .replace('<meta property="og:type"', `<meta property="og:url" content="${site}/" />\n    <meta property="og:type"`);
      },
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [absoluteSocialMeta()],
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1400,
  },
  server: { host: true },
});
