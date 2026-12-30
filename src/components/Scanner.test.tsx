import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { Scanner } from './Scanner';
import { fileToCompactJpeg } from '../services/photo';

vi.mock('../services/photo', () => ({ fileToCompactJpeg: vi.fn(async () => 'cGhvdG8='), toCompactJpeg: vi.fn() }));

const cameraFails = (name: string) => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), {
    mediaDevices: { getUserMedia: () => Promise.reject(Object.assign(new Error(name), { name })) },
  }));
};

describe('Scanner without a live camera', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("takes the photo with the phone's own camera instead", async () => {
    cameraFails('NotAllowedError');
    const onResult = vi.fn();
    render(<Scanner onResult={onResult} onCancel={() => {}} />);
    const input = await screen.findByLabelText('Use Phone Camera');
    expect(input.getAttribute('capture')).toBe('environment');
    expect(screen.getByText(/not allowed to use the camera/)).toBeTruthy();
    const file = new File(['x'], 'label.jpg', { type: 'image/jpeg' });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(onResult).toHaveBeenCalledWith('cGhvdG8='));
    expect(fileToCompactJpeg).toHaveBeenCalledWith(file);
  });

  it('does not blame permissions for other failures', async () => {
    cameraFails('NotReadableError');
    render(<Scanner onResult={() => {}} onCancel={() => {}} />);
    expect(await screen.findByText(/another app may be using/i)).toBeTruthy();
    expect(screen.queryByText(/not allowed/)).toBeNull();
  });
});
