import { GOOGLE_API_KEY, GOOGLE_CLIENT_ID } from './config';

// Google Drive access with the drive.file permission. The app can reach only
// files that this user created with it or chose in Google's file picker. Sharing
// a file in Drive is therefore not enough: the second caregiver must also pick
// it once. That is also why everything lives in two fixed files rather than in
// new files that each caregiver would have to pick again.

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
export const FOLDER_NAME = 'Family Care Hub Data';
export const FILE_NAMES = {
  records: 'family-care-hub-records.json',
  photos: 'family-care-hub-photos.json',
} as const;

export type SyncFiles = { records: string; photos: string };

export type DriveErrorKind = 'signed-out' | 'no-access' | 'offline' | 'cancelled' | 'other';
export class DriveError extends Error {
  readonly kind: DriveErrorKind;
  constructor(kind: DriveErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

type TokenResponse = { access_token?: string; expires_in?: number | string; error?: string };
type PickerDoc = { id: string; name: string };
type PickerBuilder = {
  addView: (view: unknown) => PickerBuilder;
  enableFeature: (feature: unknown) => PickerBuilder;
  setOAuthToken: (token: string) => PickerBuilder;
  setDeveloperKey: (key: string) => PickerBuilder;
  setAppId: (id: string) => PickerBuilder;
  setTitle: (title: string) => PickerBuilder;
  setCallback: (callback: (data: { action: string; docs?: PickerDoc[] }) => void) => PickerBuilder;
  build: () => { setVisible: (visible: boolean) => void };
};
type DocsView = { setMimeTypes: (types: string) => DocsView; setMode: (mode: unknown) => DocsView };

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: TokenResponse) => void;
            error_callback: (error: { type: string }) => void;
          }) => { requestAccessToken: (options: { prompt: string }) => void };
        };
      };
      picker?: {
        PickerBuilder: new () => PickerBuilder;
        DocsView: new () => DocsView;
        DocsViewMode: { LIST: unknown };
        Feature: { MULTISELECT_ENABLED: unknown };
        Action: { PICKED: string; CANCEL: string };
      };
    };
    gapi?: { load: (library: string, options: { callback: () => void; onerror: () => void }) => void };
  }
}

const scripts = new Map<string, Promise<void>>();
const loadScript = (src: string): Promise<void> => {
  let pending = scripts.get(src);
  if (!pending) {
    pending = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = () => resolve();
      script.onerror = () => {
        script.remove();
        scripts.delete(src); // so a later attempt can retry
        reject(new DriveError('offline', 'Could not reach Google.'));
      };
      document.head.appendChild(script);
    });
    scripts.set(src, pending);
  }
  return pending;
};

// Memory only, so a reload always needs one tap to reconnect.
let token: { value: string; expires: number } | null = null;

const request = async (url: string, init: RequestInit = {}): Promise<Response> => {
  if (!drive.isConnected() || !token) throw new DriveError('signed-out', 'Not connected to Google Drive.');
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      cache: 'no-store',
      headers: { ...init.headers, Authorization: `Bearer ${token.value}` },
    });
  } catch {
    throw new DriveError('offline', 'Could not reach Google Drive.');
  }
  if (response.ok) return response;
  if (response.status === 401) {
    token = null;
    throw new DriveError('signed-out', 'The Google Drive connection expired.');
  }
  // Google answers 403 both for "no permission" and for "too many requests".
  const reason = response.status === 403 ? await response.text().catch(() => '') : '';
  if (response.status === 404 || (response.status === 403 && !/rateLimit/i.test(reason))) {
    throw new DriveError('no-access', 'The shared files are not available to this Google account.');
  }
  throw new DriveError('other', `Google Drive returned error ${response.status}.`);
};

const createFile = async (metadata: object): Promise<string> => {
  const response = await request(`${API}?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(metadata),
  });
  return (await response.json()).id;
};

export const drive = {
  /** Loads Google's sign-in script early. Failure is fine: connect() retries. */
  preload: (): void => {
    loadScript('https://accounts.google.com/gsi/client').catch(() => {});
  },

  isConnected: (): boolean => token !== null && token.expires > Date.now(),

  /** Opens Google's sign-in window. Must be called from a tap. */
  connect: async (): Promise<void> => {
    if (drive.isConnected()) return;
    await loadScript('https://accounts.google.com/gsi/client');
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) throw new DriveError('offline', 'Google sign-in did not load.');
    await new Promise<void>((resolve, reject) => {
      oauth2
        .initTokenClient({
          client_id: GOOGLE_CLIENT_ID,
          scope: SCOPE,
          callback: (response) => {
            if (response.error || !response.access_token) {
              reject(new DriveError('cancelled', 'Google Drive access was not granted.'));
              return;
            }
            // Treated as expired a minute early, so a sync does not fail halfway.
            const lifetime = (Number(response.expires_in) || 3600) - 60;
            token = { value: response.access_token, expires: Date.now() + lifetime * 1000 };
            resolve();
          },
          error_callback: () => reject(new DriveError('cancelled', 'The Google sign-in window was closed or blocked.')),
        })
        .requestAccessToken({ prompt: '' });
    });
  },

  disconnect: (): void => {
    token = null;
  },

  /** Finds the sync files this account already has access to through the app. */
  find: async (): Promise<SyncFiles | null> => {
    const findOne = async (kind: keyof SyncFiles): Promise<string | undefined> => {
      const query = `appProperties has { key='fchFile' and value='${kind}' } and trashed=false`;
      // Oldest first, so every device settles on the same file.
      const params = new URLSearchParams({ q: query, orderBy: 'createdTime', fields: 'files(id)' });
      return (await (await request(`${API}?${params}`)).json()).files?.[0]?.id;
    };
    const [records, photos] = [await findOne('records'), await findOne('photos')];
    return records && photos ? { records, photos } : null;
  },

  create: async (): Promise<SyncFiles> => {
    const folder = await createFile({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' });
    const make = (kind: keyof SyncFiles) =>
      createFile({
        name: FILE_NAMES[kind],
        mimeType: 'application/json',
        parents: [folder],
        appProperties: { fchFile: kind },
      });
    return { photos: await make('photos'), records: await make('records') };
  },

  /** Lets the user grant access to files another caregiver shared. Null if they cancel. */
  pick: async (): Promise<SyncFiles | null> => {
    await loadScript('https://apis.google.com/js/api.js');
    await new Promise<void>((resolve, reject) => {
      const onerror = () => reject(new DriveError('offline', "Google's file picker did not load."));
      if (window.gapi) window.gapi.load('picker', { callback: resolve, onerror });
      else onerror();
    });
    const picker = window.google?.picker;
    if (!picker || !token) throw new DriveError('offline', "Google's file picker did not load.");

    const accessToken = token.value;
    const docs = await new Promise<PickerDoc[] | null>((resolve) => {
      new picker.PickerBuilder()
        .addView(new picker.DocsView().setMimeTypes('application/json').setMode(picker.DocsViewMode.LIST))
        .enableFeature(picker.Feature.MULTISELECT_ENABLED)
        .setOAuthToken(accessToken)
        .setDeveloperKey(GOOGLE_API_KEY)
        .setAppId(GOOGLE_CLIENT_ID.split('-')[0]) // the Cloud project number
        .setTitle('Select both Family Care Hub files')
        .setCallback((data) => {
          if (data.action === picker.Action.PICKED) resolve(data.docs ?? []);
          else if (data.action === picker.Action.CANCEL) resolve(null);
        })
        .build()
        .setVisible(true);
    });
    if (!docs) return null;
    const records = docs.find((doc) => doc.name === FILE_NAMES.records)?.id;
    const photos = docs.find((doc) => doc.name === FILE_NAMES.photos)?.id;
    if (!records || !photos) {
      throw new DriveError('other', `Select both files: ${FILE_NAMES.records} and ${FILE_NAMES.photos}.`);
    }
    return { records, photos };
  },

  revision: async (id: string): Promise<string> => {
    const file = await (await request(`${API}/${id}?fields=headRevisionId,trashed`)).json();
    if (file.trashed) throw new DriveError('no-access', 'The shared files were deleted from Google Drive.');
    return file.headRevisionId ?? '';
  },

  read: async (id: string): Promise<string> => (await request(`${API}/${id}?alt=media`)).text(),

  /** Returns the new revision. */
  write: async (id: string, content: string): Promise<string> => {
    const response = await request(`${UPLOAD}/${id}?uploadType=media&fields=headRevisionId`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: content,
    });
    return (await response.json()).headRevisionId ?? '';
  },
};

export type Drive = Pick<typeof drive, 'revision' | 'read' | 'write'>;
