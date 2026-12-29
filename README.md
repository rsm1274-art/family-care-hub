<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Family Care Hub

A local-first app for caregivers to keep critical medical information for the
people they look after, available fast in an emergency.

**Everything stays on your device by default.** There is no server and no
account required. If you turn on cloud sync (below), your own cloud storage
account -- never one we operate -- is what carries data between your devices.

---

## Run Locally

**Prerequisites:** Node.js 22.12+

```bash
npm install
npm run dev
```

Other scripts: `npm test` (vitest), `npm run build` (typecheck + build),
`npm run lint`.

The dev server binds to localhost. For testing on a phone on your own network,
opt in per run with `npm run dev -- --host`.

---

## Sync between caregivers (optional)

> **Status: built, not yet tested against real Google accounts.** The released
> app is built without it. See `HANDOFF.md` for the test to run first.

Caregivers can keep the same records on several devices through a folder in one
caregiver's Google Drive. This project runs no server.

**How edits merge**
- Edits to different people, medications or fields are all kept.
- If two caregivers change the same field, the later edit is kept and the app
  shows both values to check. Allergies and conditions are combined instead.
- If one caregiver deletes a person while another is making changes to them, the
  person is kept.

**Turning it on for a deployment**
1. In a Google Cloud project, enable the **Google Drive API** and the **Google
   Picker API**.
2. Create an OAuth 2.0 **Web application** client ID. Add your site's origin (and
   `http://localhost:3000`) under "Authorized JavaScript origins". The only scope
   is `drive.file`.
3. Create an **API key** in the same project. Restrict it to the Picker API and
   to your site plus `https://docs.google.com/*`.
4. Set `VITE_GOOGLE_CLIENT_ID` and `VITE_GOOGLE_API_KEY` when building. For GitHub
   Pages, add them as repository **variables** (Settings → Secrets and variables →
   Actions → Variables).

**Adding a caregiver**
1. In Settings, connect Google Drive and wait for the first sync.
2. In Google Drive, share the "Family Care Hub Data" folder with them as an Editor.
3. In Settings, tap **Invite a Caregiver** and give them the code directly.
4. On their device, on the first screen, they tap **Join another caregiver**,
   select both files, and enter the code.

Google limits the app to files each person created or selected, which is why the
new caregiver has to select them. Google also asks for a reconnect after a reload
and about once an hour.

---

## Security

Claims below describe what the code actually does. Anything the app does not
implement is not listed.

### Encryption at rest
- Records are encrypted with **AES-256-GCM** before being written to
  `localStorage`. Each photo is encrypted the same way and stored in IndexedDB,
  which has far more room.
- A random 256-bit data key encrypts your records. That key is itself
  encrypted twice over: once with a key derived from your PIN, once with a key
  derived from your recovery code. Key derivation is **PBKDF2-SHA256 at 600,000
  iterations**.
- The data key exists **only in memory while the app is unlocked**. It is never
  written to disk. Closing, reloading or locking the app discards it.
- The app **locks itself after 5 minutes** without use, or at once from the lock
  button on the dashboard.
- Release builds ship a Content Security Policy that blocks the app from
  connecting to any other server.
- Your PIN is never stored, in any form. It is used to derive a key, and that
  key either unwraps the data key or it does not.

### Recovery
- A **160-bit recovery code** is issued once, when you first set your PIN. It is
  the only way back into your data if you forget the PIN. There is no server and
  no account, so nobody can reset it for you.
- While you still know your PIN, **Settings → Get a New Recovery Code** replaces a
  lost code. Backups saved earlier still open with the old one.
- Using the recovery code retires it and issues a new one, because the old code
  has just been typed into a field.
- **Changing your PIN** re-encrypts only the data key, not your records, so it
  is instant no matter how many photos you have stored.

### Integrity
- AES-GCM is authenticated: records that have been altered outside the app fail
  to decrypt. The app then refuses to open rather than showing you corrupted or
  partial medical information, and it leaves the stored data untouched.

### Backups
- The export is **encrypted** — it is the same ciphertext, plus the wrapped keys
  needed to open it. It is safe to keep on a cloud drive or USB stick.
- A restored backup opens only with the PIN that was in use when it was taken.

### Sync
- Records and photos are encrypted with the same data key before upload. Google
  can see the files, their size and who has access, but not their contents.
- An invite wraps the data key with a one-time 160-bit code. The code is never
  uploaded, and the first device to join removes the invite.
- Every invited caregiver holds the data key. Unsharing the folder stops further
  updates but does not remove records from their device.
- Sync is not a backup. A deletion spreads to every device.

### Emergency QR code
- The emergency QR encodes the selected person's name, date of birth, blood type,
  allergies, conditions, emergency contact, doctor and medications **in plain text, unencrypted and
  deliberately so** — it is meant to be readable by a paramedic with any phone.
- Treat it like a printed medical card. Show it only to people you are willing
  to hand that information to.

---

## What this app cannot protect you from

- **Losing the device.** Your records exist only here. Export an encrypted
  backup and keep it somewhere else; that is the only disaster recovery
  available.
- **Running out of space.** Photos are limited by the free space the browser
  allows on your device. The app warns you when a change could not be saved.
- **Losing both the PIN and the recovery code.** The data is then unrecoverable,
  by design. That is the cost of nobody else holding your key.
- **Someone who has both your device and your PIN.** A 6-digit PIN is short on
  purpose, for one-handed use under stress. It is not a defence against a
  determined attacker who physically holds your device.

---

## Disclaimer

Family Care Hub is built to keep your data private, but you should still follow
basic precautions: choose a PIN that is not your birthday, keep your device
locked, and store your recovery code somewhere separate from the device.

This app has not undergone an independent security audit.
