# Family Care Hub: Project State

**Last updated:** December 29, 2026 (v1.3.0)

`docs/HANDOFF.md` is the August 2026 handoff. It is kept for its design history and is out of date.

## What this is

A local-first PWA for family caregivers: React, TypeScript, Vite 8, Tailwind 4. Records are encrypted with AES-256-GCM in `localStorage`; photos are encrypted separately in IndexedDB. In memory, photos sit inline on each record. `src/services/recordPhotos.ts` splits them out on save and puts them back on unlock. There is no backend. GitHub Pages serves it from `/family-care-hub/`, and every push to `main` deploys.

## Commands

```bash
npm ci
npm run dev      # http://localhost:3000/family-care-hub/
npm run lint
npm test
npm run build
npm run preview  # serves the production build, with the service worker and CSP
```

Node 22.12 or later is required. `.github/workflows/ci.yml` runs lint, tests and build on every pull request.

## Invariants

1. **A failed decrypt must throw, never return a fallback.** Callers save what they read, so "no data" would overwrite intact records.
2. **Backups must include `VAULT_KEYS`.** Without them the ciphertext can never be opened.
3. **The v1 to v2 migration writes everything in one step**, with no `await` between writes.
4. **A failed save must be visible.** It shows a red banner and pauses auto-lock.
5. **Never call `localStorage.clear()` or delete caches without the prefix check.** Every project on the same github.io origin shares both.
6. **The service worker must precache every built file.** `vite.config.ts` fills in the list and fails the build if it cannot.
7. **The emergency text must say when something is missing or cut.** Silence could be read as "no allergies".
8. **The Terms page must stay true of the code.** Sync wording switches on `syncAvailable`.
9. **Store photos before the records that name them, and delete them after.** A photo that cannot be read keeps its id and never blocks the medical text.
10. **Backups must include photos** (`fch_photos`) and must report any they could not read.
11. **Every new screen or dialog must call `useBackLayer`**, or the Back button skips it. `Modal` already does.

12. **Never apply remote changes while a form is open**, and never `await` between checking for local edits and applying them. Either would let old values overwrite new ones.

## Google Drive sync

Off until `VITE_GOOGLE_CLIENT_ID` and `VITE_GOOGLE_API_KEY` are set as repository variables.

- `src/services/sync/replica.ts`: the merge. Pure functions with a stamp per field and a tombstone per deletion. A randomized test checks that devices always converge, even when uploads are lost.
- `src/services/sync/syncEngine.ts`: one round of download, merge, save, upload.
- `src/services/sync/googleDrive.ts`: sign-in, file picker, two fixed files.
- `src/useDriveSync.ts`: when to sync, and connection state.

**Not yet proven.** Automated tests use a simulated Google. Before turning sync on for families, test on two phones with two real Google accounts:

1. Connect on phone A, share the folder, invite, and join on phone B. This proves the picker gives B lasting access to files A owns.
2. Turn on airplane mode on both. Change different fields of one person, then reconnect both. Both changes should appear on both phones.
3. Repeat with the same field. The second phone should show both values.
4. Add a photo on each phone and confirm it appears on the other.
5. Reload B and tap Reconnect. It should not ask for the files again.
6. Unshare the folder. B should show an error and keep its records.

Known limits: Google requires a reconnect tap after a reload and about hourly; a removed caregiver keeps the key and what they already have; the photos file is uploaded whole when a photo is added.

## Possible next steps

- Support a longer PIN or passphrase.
- Commission an independent security review.
