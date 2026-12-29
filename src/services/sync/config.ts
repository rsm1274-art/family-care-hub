/**
 * Google Drive sync is offered only when the build has both values. Neither is
 * secret: both ship in the page, and Google restricts them to this site.
 */
export const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';
export const GOOGLE_API_KEY = import.meta.env.VITE_GOOGLE_API_KEY ?? '';
export const syncAvailable = Boolean(GOOGLE_CLIENT_ID && GOOGLE_API_KEY);
