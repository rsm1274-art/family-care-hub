<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Family Care Hub

A local-first app for caregivers to keep critical medical information for the
people they look after, available fast in an emergency.

**Everything stays on your device.** There is no server and no account. Records
leave the device only in a file you choose to send or save.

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

## Share one person's record

You can send one person's record to someone else who uses the app. For example,
you can share your father's record with your brother.

1. Open the person and tap the **Share** icon, or use **Settings → Share a Record**.
2. Choose a password for the file, then send the file by text, email or AirDrop.
3. Give the password **separately**, such as by phone call.
4. The receiver opens **Settings → Open a Shared Record**, picks the file and enters
   the password.

**Later changes:** share the record again, in either direction. The app recognizes
the person and shows each difference before it saves anything.
- If only the sender changed something, the update is preselected.
- If both changed the same thing, the receiver must choose. Allergies and
  conditions can also be combined.
- A medication is compared as a whole, so one person's dosage is never paired
  with the other's frequency.
- Removed medications and documents are shown as removals.

Sharing is not automatic. Each person's copy changes only when they open a file.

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

### Shared record files
- The file is encrypted with **AES-256-GCM**, using a key derived from the password
  you choose (PBKDF2-SHA256, 600,000 iterations). It has no link to your PIN.
- The file contains one person's record. It cannot open anything else on your device.
- **The password is the only protection.** Anyone who gets the file can try to
  guess it for as long as they like. The app requires 12 characters and refuses
  some obvious choices, but it cannot detect every weak password.
- You cannot take back a record after someone opens it.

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
