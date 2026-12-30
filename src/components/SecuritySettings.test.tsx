import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { cryptoService } from '../services/cryptoService';
import { rekeyVault } from '../services/rekey';
import { SecuritySettings } from './SecuritySettings';

const issued: string[] = [];
const onRekey = vi.fn(async (pin: string) => { issued.push(await rekeyVault(pin)); });
beforeEach(async () => {
  localStorage.clear();
  onRekey.mockClear();
  issued.length = 0;
  await cryptoService.setupPin('123456');
  render(<SecuritySettings onRekey={onRekey} onLock={() => {}} onErase={() => {}} />);
});
afterEach(cleanup);

const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submitPinChange = (current: string, next = '835162') => {
  fireEvent.click(screen.getByRole('button', { name: 'Change PIN' }));
  fill('Current PIN', current);
  fill('New PIN', next);
  fill('Confirm New PIN', next);
  fireEvent.submit(screen.getByLabelText('Current PIN').closest('form')!);
};

it('changes the PIN', async () => {
  submitPinChange('123456');
  await vi.waitFor(() => expect(issued).toHaveLength(1), { timeout: 5000 });
  expect(await cryptoService.unlock('835162')).toBe(true);
  expect(await cryptoService.unlock('123456')).toBe(false);
});

it('refuses when the current PIN is wrong', async () => {
  submitPinChange('000000');
  await screen.findByText(/current PIN is not correct/, {}, { timeout: 5000 });
  expect(await cryptoService.unlock('123456')).toBe(true);
});

it('refuses an easy new PIN', () => {
  submitPinChange('123456', '654321');
  expect(screen.getByText(/too easy to guess/)).toBeTruthy();
  expect(onRekey).not.toHaveBeenCalled();
});

it('issues a new recovery code', async () => {
  fireEvent.click(screen.getByRole('button', { name: /new recovery code/i }));
  fill('Current PIN', '123456');
  fireEvent.submit(screen.getByLabelText('Current PIN').closest('form')!);
  await vi.waitFor(() => expect(issued).toHaveLength(1), { timeout: 5000 });
  expect(await cryptoService.unlockWithRecovery(issued[0])).toBe(true);
});
