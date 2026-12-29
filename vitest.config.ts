import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify('test') },
  test: {
    // happy-dom supplies localStorage; Web Crypto comes from Node's globalThis.
    environment: 'happy-dom',
    setupFiles: ['fake-indexeddb/auto'], // happy-dom has no IndexedDB
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
