import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { cryptoService } from '../services/cryptoService';
import { SecuritySettings } from './SecuritySettings';

const onNewRecoveryCode = vi.fn();
beforeEach(async () => {
  localStorage.clear();
  onNewRecoveryCode.mockClear();
  await cryptoService.setupPin('123456');
  render(<SecuritySettings onNewRecoveryCode={onNewRecoveryCode} onLock={() => {}} onErase={() => {}} />);
});
afterEach(cleanup);

const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submitPinChange = (current: string) => {
  fireEvent.click(screen.getByRole('button', { name: 'Change PIN' }));
  fill('Current PIN', current);
  fill('New PIN', '654321');
  fill('Confirm New PIN', '654321');
  fireEvent.submit(screen.getByLabelText('Current PIN').closest('form')!);
};

it('changes the PIN', async () => {
  submitPinChange('123456');
  await screen.findByText(/PIN changed/, {}, { timeout: 5000 });
  expect(await cryptoService.unlock('654321')).toBe(true);
  expect(await cryptoService.unlock('123456')).toBe(false);
});

it('refuses when the current PIN is wrong', async () => {
  submitPinChange('000000');
  await screen.findByText(/current PIN is not correct/, {}, { timeout: 5000 });
  expect(await cryptoService.unlock('123456')).toBe(true);
});

it('issues a new recovery code', async () => {
  fireEvent.click(screen.getByRole('button', { name: /new recovery code/i }));
  fill('Current PIN', '123456');
  fireEvent.submit(screen.getByLabelText('Current PIN').closest('form')!);
  await vi.waitFor(() => expect(onNewRecoveryCode).toHaveBeenCalled(), { timeout: 5000 });
  expect(await cryptoService.unlockWithRecovery(onNewRecoveryCode.mock.calls[0][0])).toBe(true);
});
