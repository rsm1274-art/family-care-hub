import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import App from './App';
import { cryptoService } from './services/cryptoService';
import { isEncrypted, saveSecure } from './services/secureStorage';
import { editMedication } from './services/sharedRecord';
import { openShare, sealShare } from './services/shareFile';
import { getPhotos } from './services/photoStore';
import { AUTO_LOCK_MS } from './useAutoLock';
import { seedV1Vault } from './services/testSupport';
import type { Person } from './types';

const STORAGE_KEY_PEOPLE = 'fch_secure_people';
const PIN = '123456';

const ADA: Person = {
  id: '1',
  name: 'Ada Lovelace',
  dob: '1815-12-10',
  bloodType: 'O+',
  insuranceProvider: 'Acme',
  policyNumber: 'P-1',
  medicalConditions: 'none',
  allergies: 'penicillin',
  primaryPhysician: 'Dr Babbage',
  physicianContact: '555-0100',
};

// happy-dom does not implement window.alert, so there is nothing to spy on --
// define it outright.
const alertMock = vi.fn();

const enterPin = (pin: string) => {
  for (const digit of pin) {
    fireEvent.click(screen.getByRole('button', { name: digit }));
  }
};

describe('App data-at-rest wiring', () => {
  beforeEach(async () => {
    localStorage.clear();
    cryptoService.lock();
    // Establish a PIN, then lock so the UI starts at the unlock prompt.
    await cryptoService.setupPin(PIN);
    cryptoService.lock();
    alertMock.mockClear();
    window.alert = alertMock;
    window.confirm = () => true; // these seed one record list, so the app asks about the others
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('migrates pre-encryption plaintext records on first unlock', async () => {
    localStorage.setItem(STORAGE_KEY_PEOPLE, JSON.stringify([ADA]));
    expect(isEncrypted(localStorage.getItem(STORAGE_KEY_PEOPLE)!)).toBe(false);

    render(<App />);
    enterPin(PIN);

    // Records decrypt and reach the dashboard...
    await waitFor(() => expect(screen.getByText(/Ada Lovelace/)).toBeTruthy(), {
      timeout: 5000,
    });

    // ...and the save effect seals them on the way through.
    await waitFor(() => {
      const raw = localStorage.getItem(STORAGE_KEY_PEOPLE)!;
      expect(isEncrypted(raw)).toBe(true);
      expect(raw).not.toContain('penicillin');
    }, { timeout: 5000 });
  });

  it('keeps records encrypted across a normal unlock', async () => {
    await cryptoService.setupPin(PIN);
    await saveSecure(STORAGE_KEY_PEOPLE, [ADA]);
    cryptoService.lock();

    render(<App />);
    enterPin(PIN);

    await waitFor(() => expect(screen.getByText(/Ada Lovelace/)).toBeTruthy(), {
      timeout: 5000,
    });
    expect(isEncrypted(localStorage.getItem(STORAGE_KEY_PEOPLE)!)).toBe(true);
  });

  // The regression this whole design exists to prevent: a failed decrypt must
  // not land on an empty dashboard, because the save effect would then write
  // those empty lists straight over the user's real medical records.
  it('does not overwrite records it failed to decrypt', async () => {
    await cryptoService.setupPin(PIN);
    await saveSecure(STORAGE_KEY_PEOPLE, [ADA]);

    const envelope = JSON.parse(localStorage.getItem(STORAGE_KEY_PEOPLE)!);
    const bytes = atob(envelope.data).split('');
    bytes[0] = String.fromCharCode(bytes[0].charCodeAt(0) ^ 0xff);
    envelope.data = btoa(bytes.join(''));
    const corrupted = JSON.stringify(envelope);
    localStorage.setItem(STORAGE_KEY_PEOPLE, corrupted);
    cryptoService.lock();

    render(<App />);
    enterPin(PIN);

    await waitFor(() => expect(alertMock).toHaveBeenCalled(), { timeout: 5000 });

    // Still locked, and the ciphertext on disk is byte-for-byte untouched.
    expect(screen.queryByText(/Ada Lovelace/)).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY_PEOPLE)).toBe(corrupted);
  });
});

describe('App recovery wiring', () => {
  beforeEach(() => {
    localStorage.clear();
    cryptoService.lock();
    alertMock.mockClear();
    window.alert = alertMock;
  });
  afterEach(cleanup);

  it('shows the recovery code after first-time setup', async () => {
    render(<App />);
    enterPin(PIN);
    expect(screen.getByRole('alert').textContent).toMatch(/too easy/);
    enterPin('835162'); // create
    await waitFor(() => expect(screen.getByText(/confirm|re-enter/i)).toBeTruthy(), {
      timeout: 10000,
    }).catch(() => {}); // heading wording is not the assertion
    enterPin('835162'); // confirm

    await waitFor(() => expect(screen.getByText(/save your recovery code/i)).toBeTruthy(), {
      timeout: 15000,
    });
    expect(screen.getByText(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){7}$/)).toBeTruthy();
  }, 30000);

  // The Phase 1 regression this task exists to close: a v1 user could see the
  // unlock screen but never actually get in, because unlock() reads a v2 vault.
  it('lets a v1 user in with their existing PIN', async () => {
    await seedV1Vault(PIN, { [STORAGE_KEY_PEOPLE]: [ADA] });

    render(<App />);
    enterPin(PIN);

    await waitFor(() => expect(screen.getByText(/save your recovery code/i)).toBeTruthy(), {
      timeout: 15000,
    });
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY_PEOPLE)!).v).toBe(2);
  }, 30000);

  it('rejects a wrong PIN on a v1 vault without destroying data', async () => {
    await seedV1Vault(PIN, { [STORAGE_KEY_PEOPLE]: [ADA] });
    const before = localStorage.getItem(STORAGE_KEY_PEOPLE);

    render(<App />);
    enterPin('999999');

    await waitFor(() => expect(screen.getByText(/invalid pin/i)).toBeTruthy(), {
      timeout: 15000,
    });
    expect(localStorage.getItem(STORAGE_KEY_PEOPLE)).toBe(before);
  }, 30000);

  it('slows down after five wrong PINs, even across a restart', async () => {
    await cryptoService.setupPin(PIN);
    cryptoService.lock();
    render(<App />);
    for (let i = 0; i < 5; i++) {
      enterPin('835162');
      await waitFor(() => expect(screen.getByRole('status').getAttribute('aria-label')).toMatch(/^6/));
      await waitFor(() => expect(screen.getByRole('status').getAttribute('aria-label')).toMatch(/^0/), { timeout: 5000 });
    }
    expect(screen.getByRole('alert').textContent).toMatch(/too many wrong PINs/i);
    cleanup();
    render(<App />);
    enterPin(PIN);
    expect(screen.getByRole('status').getAttribute('aria-label')).toMatch(/^0/);
  }, 30000);

  it('issues another code if the app closed before the first was confirmed', async () => {
    const lost = await cryptoService.setupPin(PIN);
    for (const key of ['fch_secure_people', 'fch_secure_meds', 'fch_secure_documents']) await saveSecure(key, []);
    cryptoService.lock();
    render(<App />);
    enterPin(PIN);
    await screen.findByText(/save your recovery code/i, {}, { timeout: 5000 });
    expect(screen.queryByText(lost)).toBeNull();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(cryptoService.recoveryUnconfirmed()).toBe(false);
  }, 30000);

  it('locks the recovery screens after the idle period', async () => {
    const code = await cryptoService.setupPin(PIN);
    cryptoService.lock();
    render(<App />);
    fireEvent.click(screen.getByText(/forgot your pin/i));
    fireEvent.change(screen.getByLabelText(/recovery code/i), { target: { value: code } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByText('Choose a new PIN', {}, { timeout: 5000 });
    const later = Date.now() + AUTO_LOCK_MS + 1;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    window.dispatchEvent(new Event('pointerdown'));
    await screen.findByText(/enter your 6-digit pin/i);
    expect(cryptoService.isUnlocked()).toBe(false);
    vi.restoreAllMocks();
  }, 30000);

  it('does not present a lost medication list as an empty one', async () => {
    await cryptoService.setupPin(PIN);
    await saveSecure(STORAGE_KEY_PEOPLE, [ADA]);
    await saveSecure('fch_secure_documents', []);
    cryptoService.lock();
    const confirm = vi.fn<(message: string) => boolean>(() => false);
    window.confirm = confirm as unknown as typeof window.confirm;
    render(<App />);
    enterPin(PIN);
    await waitFor(() => expect(confirm).toHaveBeenCalled(), { timeout: 5000 });
    expect(confirm.mock.calls[0][0]).toMatch(/missing: medications\./);
    expect(screen.queryByText(/Ada Lovelace/)).toBeNull();
    expect(localStorage.getItem('fch_secure_meds')).toBeNull();
  }, 30000);

  it('offers a forgot-PIN route to recovery', async () => {
    await cryptoService.setupPin(PIN);
    cryptoService.lock();

    render(<App />);
    fireEvent.click(screen.getByText(/forgot your pin/i));
    expect(screen.getByLabelText(/recovery code/i)).toBeTruthy();
  }, 30000);
});

describe('App record management', () => {
  const MED = { id: 'm1', personId: '1', name: 'Lisinopril', dosage: '10mg', frequency: 'Daily', labelPhotoData: 'A'.repeat(50_000) };

  beforeEach(async () => {
    localStorage.clear();
    alertMock.mockClear();
    window.alert = alertMock;
    window.confirm = () => true;
    await cryptoService.setupPin(PIN);
    cryptoService.confirmRecoveryCode();
    await saveSecure(STORAGE_KEY_PEOPLE, [ADA]);
    await saveSecure('fch_secure_meds', [MED]);
    await saveSecure('fch_secure_documents', []);
    cryptoService.lock();
    render(<App />);
    enterPin(PIN);
    await screen.findByText(/Ada Lovelace/, {}, { timeout: 5000 });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const stored = async (key: string) => JSON.parse(await cryptoService.decrypt(localStorage.getItem(key)!));

  it('moves photos saved by v1.0 out of localStorage on unlock', async () => {
    await waitFor(async () => {
      const [med] = await stored('fch_secure_meds');
      expect(med.labelPhotoData).toBeUndefined();
      expect(med.labelPhotoId).toBeTruthy();
    });
    expect(localStorage.getItem('fch_secure_meds')!.length).toBeLessThan(1000);
    fireEvent.click(screen.getByText(/Ada Lovelace/));
    expect(screen.getByRole('button', { name: 'View Label' })).toBeTruthy();
  });

  // The QR used to embed label photos, which overflowed it and blanked the app.
  it('shows emergency info for someone whose medication has a photo', () => {
    fireEvent.click(screen.getByText(/Ada Lovelace/));
    fireEvent.click(screen.getByText('Emergency Info'));
    expect(screen.getByText(/ALLERGIES: penicillin/)).toBeTruthy();
  });

  it("deletes a person together with that person's medications", async () => {
    fireEvent.click(screen.getByText(/Ada Lovelace/));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Profile' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Profile' }));

    expect(screen.getByText(/no profiles found/i)).toBeTruthy();
    await waitFor(async () => {
      expect(await stored(STORAGE_KEY_PEOPLE)).toEqual([]);
      expect(await stored('fch_secure_meds')).toEqual([]);
    });
  });

  it('saves an edit made immediately before locking', async () => {
    fireEvent.click(screen.getByText(/Ada Lovelace/));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Profile' }));
    fireEvent.change(screen.getByLabelText('Known Allergies'), { target: { value: 'latex' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lock' }));

    await screen.findByText(/enter your 6-digit pin/i);
    expect(cryptoService.isUnlocked()).toBe(false);
    expect(screen.queryByText(/Ada Lovelace/)).toBeNull();
    await cryptoService.unlock(PIN);
    expect((await stored(STORAGE_KEY_PEOPLE))[0].allergies).toBe('latex');
  });

  it('warns when a change could not be saved', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const real = localStorage;
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => real.getItem(key),
      setItem: () => { throw new DOMException('full', 'QuotaExceededError'); },
    });
    fireEvent.click(screen.getByText(/Ada Lovelace/));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Medication' }));
    fireEvent.click(screen.getByRole('button', { name: 'Update Medication' }));
    expect(await screen.findByText(/NOT saved/)).toBeTruthy();
  });

  it('does not rewrite records when only moving between screens', async () => {
    // Let the one-time photo move finish first.
    await waitFor(async () => expect((await stored('fch_secure_meds'))[0].labelPhotoId).toBeTruthy());
    const before = localStorage.getItem(STORAGE_KEY_PEOPLE);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    return new Promise((r) => setTimeout(r, 300)).then(() =>
      expect(localStorage.getItem(STORAGE_KEY_PEOPLE)).toBe(before));
  });

  it('shares one encrypted record, and merges it when it comes back changed', async () => {
    let sentText = '';
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), {
      canShare: () => true,
      share: async ({ files }: { files: File[] }) => { sentText = await files[0].text(); },
    }));
    const PASSWORD = 'copper lantern tuesday';
    fireEvent.click(screen.getByText(/Ada Lovelace/));
    fireEvent.click(screen.getByRole('button', { name: 'Share Record' }));
    fireEvent.change(screen.getByLabelText('Password for this file'), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Encrypted File' }));
    expect(screen.getByRole('alert').textContent).toMatch(/at least 12/i);
    fireEvent.change(screen.getByLabelText('Password for this file'), { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Encrypted File' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Send File' }, { timeout: 5000 }));
    await waitFor(() => expect(sentText).not.toBe(''));
    expect(sentText).not.toContain('penicillin');
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));

    // The other person changes the dose and sends it back.
    const { bundle } = await openShare(JSON.parse(sentText), PASSWORD);
    const reply = await sealShare(
      { ...bundle, medications: bundle.medications.map((m) => editMedication(m, { dosage: '20mg' })) }, PASSWORD,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.change(screen.getByLabelText('Shared record file'), { target: { files: [new File([reply], 'x.txt')] } });
    fireEvent.change(await screen.findByLabelText('File password'), { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole('button', { name: 'Open File' }));
    await screen.findByText('Review Changes', {}, { timeout: 5000 });
    expect(screen.getByText('Lisinopril, 20mg, Daily')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(async () => {
      const saved = await stored('fch_secure_meds');
      expect(saved).toHaveLength(1);
      expect(saved[0]).toMatchObject({ id: 'm1', dosage: '20mg' });
      expect(saved[0].labelPhotoId).toBeTruthy();
    });
    expect(await stored(STORAGE_KEY_PEOPLE)).toHaveLength(1);
  }, 20000);

  it('changes the PIN and still has the photos afterwards', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change PIN' }));
    fireEvent.change(screen.getByLabelText('Current PIN'), { target: { value: PIN } });
    fireEvent.change(screen.getByLabelText('New PIN'), { target: { value: '835162' } });
    fireEvent.change(screen.getByLabelText('Confirm New PIN'), { target: { value: '835162' } });
    fireEvent.submit(screen.getByLabelText('Current PIN').closest('form')!);
    await screen.findByText(/save your recovery code/i, {}, { timeout: 8000 });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    // An edit now must not write back the photo ids from before.
    fireEvent.click(await screen.findByText(/Ada Lovelace/));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Medication' }));
    fireEvent.change(screen.getByLabelText('Dosage'), { target: { value: '20mg' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update Medication' }));
    await waitFor(async () => expect((await stored('fch_secure_meds'))[0].dosage).toBe('20mg'));
    const [saved] = await stored('fch_secure_meds');
    const photos = await getPhotos([saved.labelPhotoId]);
    expect(await cryptoService.decrypt(photos[saved.labelPhotoId])).toBe(MED.labelPhotoData);
  }, 20000);

  it('asks before adding people from an old unprotected share file', async () => {
    const confirm = vi.fn<(message: string) => boolean>(() => false);
    window.confirm = confirm as unknown as typeof window.confirm;
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const old = JSON.stringify({ format: 'family-care-hub-export', version: 1, people: [{ name: 'Fake Dad', medications: [] }] });
    fireEvent.change(screen.getByLabelText('Shared record file'), { target: { files: [new File([old], 'x.json')] } });
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(confirm.mock.calls[0][0]).toContain('Fake Dad');
    expect(await stored(STORAGE_KEY_PEOPLE)).toHaveLength(1);
  });

  it('remembers display settings', () => {
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Dark theme' }));
    expect(JSON.parse(localStorage.getItem('fch_settings')!).theme).toBe('light');
  });
});
