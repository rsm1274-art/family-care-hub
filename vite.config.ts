import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/**
 * Content Security Policy, build only (Vite's dev client needs inline scripts).
 * `connect-src 'self'` makes the browser itself enforce the "records never
 * leave this device" promise. Google's hosts are added only when cloud sync is
 * configured for the build.
 */
const contentSecurityPolicy = (cloudSync: boolean): Plugin => {
  const google = (hosts: string) => (cloudSync ? ` ${hosts}` : '');
  const policy = [
    "default-src 'self'",
    `script-src 'self'${google('https://accounts.google.com https://apis.google.com')}`,
    // React inline styles and Google's sign-in popup both need this.
    `style-src 'self' 'unsafe-inline'${google('https://accounts.google.com')}`,
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    `connect-src 'self'${google('https://accounts.google.com https://www.googleapis.com')}`,
    `frame-src ${cloudSync ? 'https://accounts.google.com https://docs.google.com' : "'none'"}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ');

  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
        injectTo: 'head-prepend',
      },
    ],
  };
};

/**
 * Fills in the service worker's precache list and cache version after a build.
 * Without the list, the hashed JS and CSS are missing from the cache until the
 * second visit, so someone who installs the app and then loses signal gets a
 * blank page.
 */
const serviceWorkerPrecache = (): Plugin => {
  let outDir = '';
  return {
    name: 'service-worker-precache',
    apply: 'build',
    configResolved: (config) => {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle: () => {
      const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name !== 'service-worker.js')
        .map((entry) => path.relative(outDir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
        .sort();

      const hash = createHash('sha256');
      for (const file of files) hash.update(file).update(readFileSync(path.join(outDir, file)));

      const workerPath = path.join(outDir, 'service-worker.js');
      const source = readFileSync(workerPath, 'utf8');
      const output = source
        .replace("'__BUILD_ID__'", JSON.stringify(hash.digest('hex').slice(0, 12)))
        .replace('[/* __PRECACHE__ */]', JSON.stringify(['./', ...files.map((file) => `./${file}`)]));
      if (output.includes('__BUILD_ID__') || output.includes('__PRECACHE__')) {
        throw new Error('service-worker.js placeholders were not replaced.');
      }
      writeFileSync(workerPath, output);
    },
  };
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    server: {
      port: 3000,
      // Bind to localhost only. Binding to 0.0.0.0 exposes the dev server to
      // everyone on the local network, which turns Vite's dev-server file-read
      // advisories into a real risk on untrusted wifi. For device testing, opt
      // in per-run instead: `npm run dev -- --host`.
    },
    // GitHub Pages serves the app from this subpath.
    base: '/family-care-hub/',
    plugins: [
      react(),
      tailwindcss(),
      contentSecurityPolicy(Boolean(env.VITE_GOOGLE_CLIENT_ID && env.VITE_GOOGLE_API_KEY)),
      serviceWorkerPrecache(),
    ],
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  };
});
