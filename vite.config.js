import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';

/**
 * Headers of the `/*` block in `public/_headers` (Cloudflare's format), so `vite preview` serves
 * the build under the same policy as production. The dev server does not apply them.
 * @param {string} text File contents.
 * @returns {Record<string, string>} Header name to value.
 * @throws {Error} When the file has no `/*` block or a malformed header line.
 */
export function allPathHeaders(text) {
  /** @type {Record<string, string>} */
  const headers = {};
  let inBlock = false;
  for (const line of text.split('\n')) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    if (!/^\s/u.test(line)) {
      inBlock = line.trim() === '/*';
      continue;
    }
    if (!inBlock) continue;
    const colon = line.indexOf(':');
    if (colon < 0) throw new Error(`public/_headers: malformed line "${line.trim()}"`);
    headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  if (Object.keys(headers).length === 0) throw new Error('public/_headers: no "/*" block');
  return headers;
}

/** Size budget of every output chunk, in kB of minified code (1 kB = 1000 bytes). */
const DEFAULT_CHUNK_BUDGET_KB = 500;
/**
 * Budgets of the two large chunks, by chunk name. Both load only when a run starts (the session
 * awaits them with the map), so the home page stays at the entry chunk. `render` is three.js plus
 * the scene code; three.js alone stays over 500 kB however it is split. `rapier` is the compat
 * build of Rapier, whose JavaScript carries its wasm inlined as base64.
 * @type {Record<string, number>}
 */
const CHUNK_BUDGET_KB = { render: 900, rapier: 4600 };

/**
 * Fails the build when a chunk grows past its budget, in place of the generic size warning that
 * the two large lazy chunks would always raise.
 * @returns {import('vite').Plugin} Plugin.
 */
function chunkBudget() {
  return {
    name: 'chunk-budget',
    apply: 'build',
    generateBundle(_options, bundle) {
      const over = [];
      for (const file of Object.values(bundle)) {
        if (file.type !== 'chunk') continue;
        const kb = Buffer.byteLength(file.code, 'utf8') / 1000;
        const budget = CHUNK_BUDGET_KB[file.name] ?? DEFAULT_CHUNK_BUDGET_KB;
        if (kb > budget) over.push(`${file.fileName} (chunk "${file.name}") is ${kb.toFixed(1)} kB, budget ${budget} kB`);
      }
      if (over.length > 0) this.error(`Chunk size budget exceeded:\n${over.join('\n')}`);
    },
  };
}

/** Address of the Cloudflare Pages site, used by its builds, which set `CF_PAGES`. */
const CLOUDFLARE_SITE_URL = 'https://laisaochodung.pages.dev/';
/** Social preview image under `public/`, 1200 × 630. */
const SOCIAL_IMAGE = 'og-image.png';

/**
 * Public address of the build: `SITE_URL`, else the Cloudflare Pages site on a Cloudflare build.
 * @param {Record<string, string | undefined>} env Environment variables.
 * @returns {URL | null} Address ending in a slash, or null when the build does not know its host.
 * @throws {Error} When `SITE_URL` is not an https address.
 */
export function siteUrl(env) {
  const raw = env.SITE_URL || (env.CF_PAGES === '1' ? CLOUDFLARE_SITE_URL : '');
  if (raw === '') return null;
  if (!URL.canParse(raw) || new URL(raw).protocol !== 'https:') throw new Error(`SITE_URL must be an https address, got "${raw}"`);
  const url = new URL(raw);
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
}

/**
 * Social tags that need an absolute address. The rest are in `index.html`.
 * @param {URL | null} site Public address of the build, or null when unknown.
 * @returns {import('vite').HtmlTagDescriptor[]} Tags for the head; none without an address.
 */
export function absoluteSocialTags(site) {
  if (!site) return [];
  const properties = {
    'og:url': site.href,
    'og:image': new URL(SOCIAL_IMAGE, site).href,
    'og:image:width': '1200',
    'og:image:height': '630',
  };
  return Object.entries(properties).map(([property, content]) => ({ tag: 'meta', attrs: { property, content }, injectTo: 'head' }));
}

/**
 * The page a host serves for a missing file. Its presence also stops Cloudflare Pages from
 * answering a missing file with the home page and status 200. The page may be served at any path,
 * so its links are absolute; the Content-Security-Policy allows no inline style or script.
 * @param {string} base Vite's `base`, ending in a slash.
 * @returns {string} HTML.
 */
export function notFoundPage(base) {
  return `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="color-scheme" content="light dark" />
    <title>Không tìm thấy trang – Lái sao cho đúng</title>
    <link rel="icon" type="image/svg+xml" href="${base}favicon.svg" />
  </head>
  <body>
    <h1>Không tìm thấy trang</h1>
    <p>Địa chỉ này không tồn tại hoặc đã được chuyển đi.</p>
    <p><a href="${base}">Về trang chủ Lái sao cho đúng</a></p>
  </body>
</html>
`;
}

/**
 * Adds what depends on where the build is served: the absolute social tags and `404.html`.
 * @returns {import('vite').Plugin} Plugin.
 */
function hostPages() {
  let base = '/';
  return {
    name: 'host-pages',
    apply: 'build',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: () => absoluteSocialTags(siteUrl(process.env)),
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '404.html', source: notFoundPage(base) });
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  // Cloudflare Pages serves the site at `/`. The GitHub Pages job sets SITE_BASE to the repo's
  // subpath (`/laisaochodung/`); the code builds every asset URL from `import.meta.env.BASE_URL`.
  base: process.env.SITE_BASE ?? '/',
  plugins: [tailwindcss(), svelte(), chunkBudget(), hostPages()],
  build: {
    // Licence texts of the bundled third-party code, linked from the credits page.
    license: { fileName: 'third-party-licenses.md' },
    // The per-chunk budgets of `chunkBudget` replace the generic warning; this only silences it.
    chunkSizeWarningLimit: Math.max(DEFAULT_CHUNK_BUDGET_KB, ...Object.values(CHUNK_BUDGET_KB)),
  },
  preview: {
    headers: allPathHeaders(readFileSync(new URL('./public/_headers', import.meta.url), 'utf8')),
  },
});
