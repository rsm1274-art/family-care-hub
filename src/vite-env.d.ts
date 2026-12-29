/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * OAuth client ID for Google Drive sync, from a Google Cloud project you
   * (the deployer) create. Optional: with it unset, cloud sync is simply not
   * offered. See README.md for setup.
   */
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  /** Browser API key for Google's file picker. Sync needs both. */
  readonly VITE_GOOGLE_API_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** package.json version, injected by Vite at build time. */
declare const __APP_VERSION__: string;
