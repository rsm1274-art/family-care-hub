# Family Care Hub: Project State

**Last updated:** December 29, 2026 (v1.2.0)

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
8. **The Terms page must stay true of the code.** Revise it before enabling cloud sync.

9. **Store photos before the records that name them, and delete them after.** A photo that cannot be read keeps its id and never blocks the medical text.
10. **Backups must include photos** (`fch_photos`) and must report any they could not read.
11. **Every new screen or dialog must call `useBackLayer`**, or the Back button skips it. `Modal` already does.

## Cloud sync: built, not ready, disabled

`VITE_GOOGLE_CLIENT_ID` is not passed in `deploy.yml`, so the release does not offer sync. Fix these before enabling it:

1. **Edits overwrite each other.** Sync copies whole files and the last write wins. If two caregivers edit before syncing, one loses changes without warning. Records need per-item timestamps, deletion markers and a merge step.
2. **A second Google account probably cannot see the shared folder.** The `drive.file` permission covers files the user created or opened with this app. A folder shared by someone else likely needs the Google Picker. This has never been tested with two real accounts.
3. **Sync does not reconnect after a reload.** The Google token is held in memory only, so later edits stay local until the user reconnects.
4. **The Terms page says data never leaves the device.** That would no longer be true.

## Possible next steps

- Support a longer PIN or passphrase.
- Commission an independent security review.
