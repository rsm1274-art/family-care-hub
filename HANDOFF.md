# Family Care Hub: Project State

**Last updated:** December 30, 2026 (v1.5.0)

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
2. **Backups must include `VAULT_KEYS`, and must leave the app only through `sealBackup`.** The contents alone are protected by just the PIN.
3. **The v1 to v2 migration writes everything in one step**, with no `await` between writes.
4. **A failed save must be visible.** It shows a red banner and pauses auto-lock.
5. **Never call `localStorage.clear()` or delete caches without the prefix check.** Every project on the same github.io origin shares both.
6. **The service worker must precache every built file.** `vite.config.ts` fills in the list and fails the build if it cannot.
7. **The emergency text must say when something is missing or cut.** Silence could be read as "no allergies".
8. **The Terms page must stay true of the code.**
9. **Store photos before the records that name them, and delete them after.** A photo that cannot be read keeps its id and never blocks the medical text.
10. **Backups must include photos** (`fch_photos`) and must report any they could not read.
11. **Every new screen or dialog must call `useBackLayer`**, or the Back button skips it. `Modal` already does.
12. **Change shared fields only through `sharedRecord.ts`** (`editPerson`, `editMedication`, `removeMedication`, `removeDocument`). They record the edit history that merging depends on. An edit made any other way can look like no edit at all.
13. **A medication merges as one unit.** Merging its fields separately could produce a dose nobody entered.
14. **Nothing from a shared file is saved until the user approves it.**
15. **Combining allergies must keep both texts whole.** Splitting them on commas lost real allergies.
16. **Write related localStorage keys with `commitAll`**, so running out of space cannot save half a record.
17. **Change the PIN or recovery code only through `rekeyVault`**, then reload the records. Photo ids change, so records still in memory would point at deleted photos.

## Sharing one record

v1.4.0 replaced Google Drive sync, which was never turned on. The last version with it is commit `ca038ac`.

- `src/services/shareFile.ts`: the encrypted file, password rules, and validation of what comes out.
- `src/services/sharedRecord.ts`: comparing and merging. Pure functions. Each value has a stamp for its last edit and a list of the stamps it replaced. If their value has seen my stamp, they updated mine. If neither has seen the other's, it is a conflict and the user decides.
- `src/components/ShareRecord.tsx` and `ReceiveRecord.tsx`: the two screens.

Record ids stay the same on both devices, which is how a second share finds the first. If both people typed the record in themselves, the receiver confirms the match once and the local ids change to the sender's.

Files are named `.txt` because Chrome's share sheet on Android does not accept `.json`.

Unencrypted share files from before v1.4 can still be opened, but always add new profiles. The app no longer creates them, so the old desktop app cannot open new files.

The owner tested sharing, backup restore and photos on real phones with v1.4.1.

## Security review, December 30, 2026

An independent AI review of v1.4.1 found no critical or high problems. v1.5.0 fixes the four medium findings and the low ones in the code. Still open, on the GitHub account rather than in the code:

- Require a pull request with a passing `check` before `main` can change. Every push to `main` deploys to the phones.
- Use two-factor sign-in or a passkey.
- Publish nothing untrusted under the same github.io address. Those pages can reach this app's storage.

**Not yet tested on real phones:** the v1.5 backup and restore screens, and changing the PIN.

## Possible next steps

- Support a longer PIN or passphrase for unlocking. Backups and share files already have their own passwords.
- Commission a professional security audit before offering the app beyond the family.
